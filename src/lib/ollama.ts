import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface LocalModel {
  name: string;
  size: number;
  modified_at?: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export async function checkOllama(): Promise<string> {
  return invoke<string>("ollama_status");
}

export async function getLocalModels(): Promise<LocalModel[]> {
  return invoke<LocalModel[]>("list_ollama_models");
}

export async function installModel(modelName: string): Promise<string> {
  return invoke<string>("pull_ollama_model", { modelName });
}

export async function askLocalTutor(model: string, messages: ChatMessage[], jsonMode = false): Promise<string> {
  return invoke<string>("chat_with_ollama", { model, messages, jsonMode });
}

export async function askLocalTutorStream(
  model: string,
  messages: ChatMessage[],
  onChunk: (chunk: string) => void,
  numPredict = 448
): Promise<string> {
  const requestId = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const eventName = `hermione:tutor-stream:${requestId}`;
  const unlisten = await listen<string>(eventName, (event) => {
    onChunk(event.payload);
  });

  try {
    return await invoke<string>("chat_with_ollama_stream", {
      requestId,
      model,
      messages,
      numPredict,
      jsonMode: false
    });
  } finally {
    unlisten();
  }
}
