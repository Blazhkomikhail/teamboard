import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";

// Plans that keep Pro access (past_due = payment retry period).
const PRO_STATUSES = new Set(["active", "trialing", "past_due"]);

async function syncSubscription(subscriptionId: string) {
  // Always read the latest state from Stripe instead of trusting the event
  // payload: events can arrive late or out of order.
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const admin = createAdminClient();

  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer.id;

  let workspaceId = subscription.metadata.workspace_id;
  if (!workspaceId) {
    const { data } = await admin
      .from("workspace_billing")
      .select("workspace_id")
      .eq("stripe_customer_id", customerId)
      .maybeSingle();
    workspaceId = data?.workspace_id ?? "";
  }
  if (!workspaceId) {
    console.error("Stripe subscription without a workspace", subscription.id);
    return;
  }

  const { data: current } = await admin
  .from("workspace_billing")
  .select("stripe_subscription_id")
  .eq("workspace_id", workspaceId)
  .maybeSingle();

  if (
    !PRO_STATUSES.has(subscription.status) &&
    current?.stripe_subscription_id &&
    current.stripe_subscription_id !== subscription.id
  ) {
    // A different subscription is the current one; ignore a stale one ending.
    return;
  }

  // Since API 2025-03-31 the period lives on the subscription items.
  const periodEnd = subscription.items.data[0]?.current_period_end;

  const { error: billingError } = await admin.from("workspace_billing").upsert(
    {
      workspace_id: workspaceId,
      stripe_customer_id: customerId,
      stripe_subscription_id: subscription.id,
      status: subscription.status,
      current_period_end: periodEnd
        ? new Date(periodEnd * 1000).toISOString()
        : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "workspace_id" },
  );
  if (billingError) throw billingError;

  const { error: planError } = await admin
    .from("workspaces")
    .update({ plan: PRO_STATUSES.has(subscription.status) ? "pro" : "free" })
    .eq("id", workspaceId);
  if (planError) throw planError;
}

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });

  // The raw body is required for signature verification.
  const body = await request.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!,
    );
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }

  const admin = createAdminClient();
  const { data: seen } = await admin
    .from("stripe_events")
    .select("id")
    .eq("id", event.id)
    .maybeSingle();
  if (seen) return Response.json({ received: true, duplicate: true });

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const subscription = event.data.object.subscription;
        const id = typeof subscription === "string" ? subscription : subscription?.id;
        if (id) await syncSubscription(id);
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await syncSubscription(event.data.object.id);
        break;
      default:
        break;
    }
  } catch (error) {
    console.error("Stripe webhook failed", event.id, event.type, error);
    // A 500 makes Stripe retry later.
    return new Response("Webhook handler failed", { status: 500 });
  }

  await admin.from("stripe_events").insert({ id: event.id, type: event.type });
  return Response.json({ received: true });
}