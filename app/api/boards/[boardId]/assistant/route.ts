import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  NoSuchToolError,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { getAssistantModel } from "@/lib/assistant/model";
import { buildInstructions, resolveTimeZone } from "@/lib/assistant/prompt";
import { createBoardTools } from "@/lib/assistant/tools";
import { createClient } from "@/lib/supabase/server";

type TextPartLike = { type?: string; text?: string };

export const maxDuration = 30;

const MAX_MESSAGES = 30;
const MAX_BODY_CHARS = 100_000;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ boardId: string }> },
) {
  const { boardId } = await params;
  if (!z.string().uuid().safeParse(boardId).success) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  if (!claimsData?.claims?.sub) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (process.env.ASSISTANT_ENABLED === "false") {
    return Response.json({ error: "assistant_disabled" }, { status: 503 });
  }

  // RLS: the board is visible only to workspace members. workspace_id comes
  // from the database, never from the request body.
  const { data: board } = await supabase
    .from("boards")
    .select("id, name, workspace_id")
    .eq("id", boardId)
    .maybeSingle();
  if (!board) return Response.json({ error: "Not found" }, { status: 404 });

  const model = getAssistantModel();
  if (!model) {
    return Response.json({ error: "The assistant is not configured" }, { status: 503 });
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) {
    return Response.json({ error: "Request is too large" }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = z
    .object({
      messages: z.array(z.any()).min(1).max(MAX_MESSAGES),
      timezone: z.string().optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  const messages = parsed.data.messages as UIMessage[];

  const timeZone = resolveTimeZone(parsed.data.timezone);

  const lastUser = [...parsed.data.messages]
    .reverse()
    .find((m) => m.role === "user") as { parts?: TextPartLike[] } | undefined;

  const userText = (lastUser?.parts ?? [])
    .map((p) => (p.type === "text" ? p.text : ""))
    .join(" ");

  const tools = createBoardTools({
    supabase,
    workspaceId: board.workspace_id,
    boardId: board.id,
    timeZone,
    userText,
  });
  const startedAt = Date.now();

  const configuredLimit = Number(process.env.ASSISTANT_DAILY_LIMIT);
  const dailyLimit =
    Number.isInteger(configuredLimit) && configuredLimit > 0 ? configuredLimit : 40;

  const { data: quota, error: quotaError } = await supabase.rpc(
    "consume_assistant_quota",
    { p_limit: dailyLimit },
  );
  if (quotaError) {
    console.error("[assistant] quota check failed:", quotaError.message);
    return Response.json({ error: "quota_unavailable" }, { status: 503 });
  }
  if (!quota?.[0]?.allowed) {
    return Response.json({ error: "limit_reached" }, { status: 429 });
  }

  const result = streamText({
    model,
    instructions: buildInstructions({
      boardName: board.name,
      timeZone,
      now: new Date(),
    }),
    messages: await convertToModelMessages(messages),
    tools,
    toolApproval: {
      deleteTask: "user-approval",
      bulkUpdateTasks: async ({ taskIds }) =>
        taskIds.length > 1 ? "user-approval" : undefined,
    },
    stopWhen: isStepCount(6),
    repairToolCall: async ({ toolCall, error }) => {
      if (NoSuchToolError.isInstance(error)) return null;

      let value: unknown = toolCall.input;
      for (let i = 0; i < 3 && typeof value === "string"; i += 1) {
        try {
          value = JSON.parse(value);
        } catch {
          return null;
        }
      }
      if (typeof value !== "object" || value === null) return null;

      console.warn("[assistant] repaired tool input for", toolCall.toolName);
      return { ...toolCall, input: JSON.stringify(value) };
    },
    maxOutputTokens: 800,
    temperature: 0,
    onStepFinish: (step) => {
      console.log(
        `[assistant] step finished: ${step.finishReason}, ${Date.now() - startedAt}ms since start`,
      );
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}