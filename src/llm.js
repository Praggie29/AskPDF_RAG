import dotenv from "dotenv";
dotenv.config();
import { ChatGroq } from "@langchain/groq";

export const MODEL_NAME = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b";

let cachedLlm = null;

function getClient() {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not set in the environment.");
  }
  if (!cachedLlm) {
    cachedLlm = new ChatGroq({
      model: MODEL_NAME,
      temperature: 0,
      apiKey,
    });
  }
  return cachedLlm;
}

export function extractMessageText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && typeof part.text === "string") {
          return part.text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

export async function getLlmResponse(input) {
  const llm = getClient();
  const aiMsg = await llm.invoke(input);
  return extractMessageText(aiMsg.content);
}

export async function streamLlmResponse(input, onDelta, signal) {
  const llm = getClient();
  const stream = await llm.stream(input, signal ? { signal } : undefined);
  let fullText = "";

  for await (const chunk of stream) {
    if (signal?.aborted) break;
    const text = extractMessageText(chunk.content);
    if (text) {
      fullText += text;
      if (onDelta) onDelta(text);
    }
  }

  return fullText;
}

export default getLlmResponse;
