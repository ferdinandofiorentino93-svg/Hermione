import { invoke } from "@tauri-apps/api/core";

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
