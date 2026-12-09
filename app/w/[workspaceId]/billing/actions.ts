"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { stripe } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type State = { error?: string } | undefined;

const idSchema = z.string().uuid();

// Only the workspace owner may manage billing.
async function requireOwner(workspaceId: string) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");

  const { data: member } = await supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  if (member?.role !== "owner") return null;

  return { supabase, email: data?.claims?.email as string | undefined };
}

async function getOrCreateCustomer(workspaceId: string, email?: string) {
  const admin = createAdminClient();

  const { data: existing } = await admin
    .from("workspace_billing")
    .select("stripe_customer_id")
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (existing) return existing.stripe_customer_id;

  const customer = await stripe.customers.create({
    email,
    metadata: { workspace_id: workspaceId },
  });
  await admin
    .from("workspace_billing")
    .upsert(
      { workspace_id: workspaceId, stripe_customer_id: customer.id },
      { onConflict: "workspace_id", ignoreDuplicates: true },
    );

  // Re-read in case a concurrent request stored a different customer first.
  const { data: stored } = await admin
    .from("workspace_billing")
    .select("stripe_customer_id")
    .eq("workspace_id", workspaceId)
    .single();
  return stored!.stripe_customer_id;
}

export async function startCheckout(
  _prev: State,
  formData: FormData,
): Promise<State> {
  const parsed = idSchema.safeParse(formData.get("workspaceId"));
  if (!parsed.success) return { error: "Invalid workspace" };
  const workspaceId = parsed.data;

  const owner = await requireOwner(workspaceId);
  if (!owner) return { error: "Only the workspace owner can manage billing" };

  const priceId = process.env.STRIPE_PRICE_ID;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!priceId || !siteUrl) return { error: "Billing is not configured" };

  const { data: workspace } = await owner.supabase
    .from("workspaces")
    .select("plan")
    .eq("id", workspaceId)
    .maybeSingle();
  if (workspace?.plan === "pro") {
    return { error: "This workspace is already on the Pro plan" };
  }

  let url: string | null = null;
  try {
    const customerId = await getOrCreateCustomer(workspaceId, owner.email);
    const existing = await stripe.subscriptions.list({
      customer: customerId,
      status: "all",
      limit: 10,
    });
    const hasLive = existing.data.some((s) =>
      ["active", "trialing", "past_due"].includes(s.status),
    );
    if (hasLive) {
      return {
        error: "This workspace already has an active subscription. Use Manage billing.",
      };
    }

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${siteUrl}/w/${workspaceId}?checkout=success`,
      cancel_url: `${siteUrl}/w/${workspaceId}?checkout=canceled`,
      metadata: { workspace_id: workspaceId },
      subscription_data: { metadata: { workspace_id: workspaceId } },
    });
    url = session.url;
  } catch (error) {
    console.error("Stripe checkout failed", error);
    return { error: "Could not start checkout" };
  }

  if (!url) return { error: "Could not start checkout" };
  redirect(url);
}

export async function openBillingPortal(
  _prev: State,
  formData: FormData,
): Promise<State> {
  const parsed = idSchema.safeParse(formData.get("workspaceId"));
  if (!parsed.success) return { error: "Invalid workspace" };
  const workspaceId = parsed.data;

  const owner = await requireOwner(workspaceId);
  if (!owner) return { error: "Only the workspace owner can manage billing" };

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!siteUrl) return { error: "Billing is not configured" };

  const admin = createAdminClient();
  const { data: billing } = await admin
    .from("workspace_billing")
    .select("stripe_customer_id")
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (!billing) return { error: "There is no billing account yet" };

  let url: string | null = null;
  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: billing.stripe_customer_id,
      return_url: `${siteUrl}/w/${workspaceId}`,
    });
    url = session.url;
  } catch (error) {
    console.error("Stripe portal failed", error);
    return { error: "Could not open the billing portal" };
  }

  redirect(url);
}