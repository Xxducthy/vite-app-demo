import { GoogleGenAI, Type } from "@google/genai";
import { AIEnrichResponse } from "../types";

const getClient = () => {
  const apiKey = process.env.API_KEY;
  if (!apiKey) {
    throw new Error("API_KEY is not set");
  }
  return new GoogleGenAI({ apiKey });
};

// Simple in-memory cache
const RESULT_CACHE: Record<string, AIEnrichResponse> = {};

export const enrichWordWithAI = async (inputTerm: string): Promise<AIEnrichResponse> => {
  // Check cache first
  const normalizedTerm = inputTerm.toLowerCase().trim();
  if (RESULT_CACHE[normalizedTerm]) {
    return RESULT_CACHE[normalizedTerm];
  }

  const ai = getClient();
  
  const prompt = `Provide a detailed vocabulary breakdown for the English word "${inputTerm}" suitable for a Chinese student preparing for the Postgraduate Entrance Exam (Kaoyan).
  
  Requirement:
  1. [Crucial] Identify the intended English word. If "${inputTerm}" is a typo or incomplete (e.g. "yi"), assume the most likely high-frequency academic word (e.g. "yield"). Return this corrected word in the "term" field.
  2. Return IPA Phonetic notation for that corrected word.
  3. Provide a list of the most frequent meanings (up to 3) tested in Kaoyan exams.
  4. For EACH meaning, strictly include:
     - Part of Speech (e.g., vt., n., adj.)
     - Concise Chinese Definition (exam oriented)
     - A sophisticated English example sentence corresponding to THAT definition.
     - The Chinese translation of that example sentence.
  5. [Important] Provide a "mnemonic" (memory aid) in Chinese. This can be root/affix breakdown (etymology) or a clever association.
  6. [Important] If known, provide the "examSource" indicating where it appeared in past Kaoyan papers (e.g., "2010 Text 1", "2015 Cloze"). If specific year is unknown, label as "Frequent Exam Word".
  `;

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING, description: "The corrected/actual English word being defined" },
          phonetic: { type: Type.STRING, description: "IPA phonetic transcription" },
          mnemonic: { type: Type.STRING, description: "Memory aid / Etymology in Chinese" },
          examSource: { type: Type.STRING, description: "Past exam paper source e.g. '2005 Text 2'" },
          meanings: {
            type: Type.ARRAY,
            description: "List of meanings",
            items: {
              type: Type.OBJECT,
              properties: {
                partOfSpeech: { type: Type.STRING, description: "e.g. n., v., adj." },
                definition: { type: Type.STRING, description: "Chinese definition" },
                example: { type: Type.STRING, description: "English example sentence" },
                translation: { type: Type.STRING, description: "Chinese translation of example" }
              },
              required: ["partOfSpeech", "definition", "example", "translation"]
            }
          }
        },
        required: ["term", "phonetic", "meanings"],
      },
    },
  });

  const text = response.text;
  if (!text) throw new Error("No response from AI");

  try {
    const data = JSON.parse(text) as AIEnrichResponse;
    // Cache the result for both the original input and the corrected term
    RESULT_CACHE[normalizedTerm] = data;
    if (data.term) {
        RESULT_CACHE[data.term.toLowerCase()] = data;
    }
    return data;
  } catch (e) {
    console.error("Failed to parse JSON", e);
    throw new Error("AI response was not valid JSON");
  }
};
