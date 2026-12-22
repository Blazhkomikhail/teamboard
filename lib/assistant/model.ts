import "server-only";
import { createAI } from "agents/models/ai-sdk";

const DEFAULT_MODEL = "@cf/zai-org/glm-4.7-flash";

// Returns null when Cloudflare credentials are not configured.
export function getAssistantModel() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) return null;

  const ai = createAI({ accountId, apiToken });
  // The env value is only checked by Cloudflare at runtime.
  const modelId = (process.env.ASSISTANT_MODEL ?? DEFAULT_MODEL) as typeof DEFAULT_MODEL;
  return ai(modelId);
}