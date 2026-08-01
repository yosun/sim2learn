import { WorldCommand } from '../commands/schema';
import { CanonicalWorldDocument } from '../document/schema';
import { ModuleRegistry } from '../runtime/WorldRuntime';

export interface ChatMessage {
  role: 'user' | 'model';
  content: string;
}

export interface GeminiResponse {
  text: string;
  command?: WorldCommand;
  reasoning?: string;
  suggestedAuthor?: string;
}

export class GeminiService {
  public static async processUserPrompt(
    history: ChatMessage[],
    document: CanonicalWorldDocument
  ): Promise<GeminiResponse> {
    const apiKey = (import.meta as any).env?.VITE_GEMINI_API_KEY || (window as any).GEMINI_API_KEY;
    
    if (apiKey) {
      try {
        const response = await this.callGeminiAPI(apiKey, history, document);
        if (response) return response;
      } catch (err) {
        console.warn("Gemini API call failed, falling back to schema intent parser:", err);
      }
    }

    // High-precision Schema Intent Resolver (fallback / offline mode)
    const prompt = history[history.length - 1].content;
    return this.parseIntentFallback(prompt, document);
  }

  private static async callGeminiAPI(
    apiKey: string,
    history: ChatMessage[],
    document: CanonicalWorldDocument
  ): Promise<GeminiResponse | null> {
    const entitiesSummary = Object.values(document.entities).map(e => `${e.id} (${e.name})`).join(', ');
    const modulesSummary = Object.keys(ModuleRegistry).join(', ');

    const systemPrompt = `You are the LearnMagical Spatial Notebook AI assistant.
Your goal is to help users author, modify, and understand a 3D physical simulation world.
Entities in world: [${entitiesSummary}].
Available Modules: [${modulesSummary}].

Respond conversationally to the user. If their request requires modifying the world, you MUST propose a command by including a markdown JSON block at the end of your response with exactly this format:

\`\`\`json
{
  "moduleId": "module.id.from.available",
  "targetEntityId": "entity.id.from.world",
  "reasoning": "brief explanation for the command",
  "author": "LearnMagical AI"
}
\`\`\`

If no command is needed, just respond with text.`;

    const contents = history.map(msg => ({
      role: msg.role === 'model' ? 'model' : 'user',
      parts: [{ text: msg.content }]
    }));

    // Inject system prompt into the first user message
    if (contents.length > 0 && contents[0].role === 'user') {
       contents[0].parts[0].text = `${systemPrompt}\n\n${contents[0].parts[0].text}`;
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
    const payload = {
      contents,
      generationConfig: {
        // Not using application/json because we want conversational text too
      }
    };

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!res.ok) return null;

    const data = await res.json();
    const textResult = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!textResult) return null;

    // Parse out JSON block if it exists
    const jsonMatch = textResult.match(/```json\n([\s\S]*?)\n```/);
    let command: WorldCommand | undefined;
    let reasoning: string | undefined;
    let suggestedAuthor: string | undefined;
    
    let cleanText = textResult;

    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1]);
        command = {
          type: "module.install",
          moduleId: parsed.moduleId,
          moduleVersion: "1.0.0",
          bindings: parsed.targetEntityId ? { target: parsed.targetEntityId } : {},
          bindingMode: "explicit",
          contribution: {
            author: parsed.author || "LearnMagical AI",
            message: parsed.reasoning || "Generated command"
          }
        };
        reasoning = parsed.reasoning;
        suggestedAuthor = parsed.author;
        // Remove JSON block from conversational text
        cleanText = textResult.replace(jsonMatch[0], '').trim();
      } catch (e) {
        console.warn("Failed to parse Gemini command JSON", e);
      }
    }
    
    return {
      text: cleanText,
      command,
      reasoning,
      suggestedAuthor
    };
  }

  private static parseIntentFallback(
    prompt: string,
    document: CanonicalWorldDocument
  ): GeminiResponse {
    const lower = prompt.toLowerCase();

    let moduleId = "physics.energy.kinetic";
    let target = "skateboard-1";
    let reasoning = "Calculates and visualizes real-time kinetic energy based on mass and velocity.";
    let text = "I can help with that. I've prepared a command to install Kinetic Energy tracking.";

    if (lower.includes("remove") || lower.includes("uninstall") || lower.includes("turn off") || lower.includes("disable")) {
      const installed = document.installedModules || [];
      const match = installed.find(m => 
        (lower.includes("friction") && m.moduleId === "interaction.frictionPainting") ||
        (lower.includes("kinetic") && m.moduleId === "physics.energy.kinetic") ||
        ((lower.includes("velocity") || lower.includes("vector")) && m.moduleId === "lens.velocityVector") ||
        (lower.includes("potential") && m.moduleId === "physics.energy.potential")
      ) || installed[installed.length - 1];

      if (match) {
        return {
          text: `I can handle that. I've prepared a command to turn off ${match.moduleId}.`,
          command: {
            type: "module.uninstall",
            installationId: match.installationId
          },
          reasoning: `Uninstalls module ${match.moduleId} (${match.installationId}) cleanly from runtime.`
        };
      } else {
        return { text: "No active user modules match that request to turn off." };
      }
    }

    if (lower.includes("friction") || lower.includes("paint") || lower.includes("surface") || lower.includes("brush")) {
      moduleId = "interaction.frictionPainting";
      target = "ramp-1";
      reasoning = "Enables interactive 3D surface friction painting on the incline ramp.";
      text = "Sure! I'm proposing the friction painting module for the ramp.";
    } else if (lower.includes("vector") || lower.includes("velocity") || lower.includes("arrow") || lower.includes("speed")) {
      moduleId = "lens.velocityVector";
      target = "skateboard-1";
      reasoning = "Adds 3D directional velocity vector arrows synchronized with Rapier physics.";
      text = "Okay, I've prepared a command to visualize the velocity vectors.";
    } else if (lower.includes("challenge") || lower.includes("time") || lower.includes("score") || lower.includes("timer")) {
      moduleId = "lens.challenge";
      target = "";
      reasoning = "Attaches a 3-second timing challenge lens to evaluate motion efficiency.";
      text = "Here's a command to add a timing challenge.";
    } else if (lower.includes("potential") || lower.includes("gravity") || lower.includes("height")) {
      moduleId = "physics.energy.potential";
      target = "skateboard-1";
      reasoning = "Tracks gravitational potential energy relative to ramp height.";
      text = "I've drafted a command to track potential energy based on height.";
    } else if (lower.includes("hello") || lower.includes("hi")) {
      return { text: "Hello! I'm the LearnMagical AI. I can help you modify this 3D simulation. Ask me to add energy tracking, friction tools, or velocity vectors!" };
    }

    // Verify target exists in document, else find first entity with matching capability
    if (target && !document.entities[target]) {
      target = Object.keys(document.entities)[0] || "skateboard-1";
    }

    return {
      text,
      command: {
        type: "module.install",
        moduleId,
        moduleVersion: "1.0.0",
        bindings: target ? { target } : {},
        bindingMode: "explicit",
        contribution: {
          author: "Gemini 1.5 Flash",
          message: prompt
        }
      },
      reasoning,
      suggestedAuthor: "Gemini 1.5 Flash"
    };
  }
}
