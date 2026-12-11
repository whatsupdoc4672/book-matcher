import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';

export async function POST(req: NextRequest) {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is missing in .env.local.' },
        { status: 500 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('image');

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: 'Please upload a valid image file.' },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const base64Data = Buffer.from(bytes).toString('base64');
    const mimeType = file.type || 'image/png';

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        `Extract every visible book from this Goodreads shelf screenshot.
Return ONLY a valid JSON array with no markdown fences or extra text.
Each item must use this exact shape:
{"title": "string", "author": "string", "rating": number}
Rules:
- Use 0 if no personal star rating is visible or shown as unrated.
- If a star rating is visible (e.g. 1 to 5 stars), set rating to that number.
- Omit any item where a title is not legible.`,
      ],
      config: {
        responseMimeType: 'application/json',
      },
    });

    const rawText = response.text?.trim() || '[]';
    const parsed = JSON.parse(rawText);

    const books = Array.isArray(parsed)
      ? parsed
          .map((item) => ({
            title: typeof item?.title === 'string' ? item.title.trim() : '',
            author: typeof item?.author === 'string' ? item.author.trim() : 'Unknown Author',
            rating: typeof item?.rating === 'number' && !Number.isNaN(item.rating) ? item.rating : 0,
          }))
          .filter((b) => b.title.length > 0)
      : [];

    return NextResponse.json({ books });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to extract books from image.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}