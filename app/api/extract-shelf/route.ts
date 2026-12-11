import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';

export async function POST(request: NextRequest) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Missing GEMINI_API_KEY in server environment.' },
        { status: 500 }
      );
    }

    const formData = await request.formData();

    // Verify friend passcode if configured on the server
    const requiredPasscode = process.env.FRIEND_PASSCODE?.trim();
    if (requiredPasscode) {
      const providedPasscode = String(formData.get('passcode') ?? '').trim();
      if (!providedPasscode || providedPasscode !== requiredPasscode) {
        return NextResponse.json(
          { error: 'Invalid or missing friend passcode for screenshot scanning.' },
          { status: 401 }
        );
      }
    }

    const file = formData.get('image');
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: 'Please upload an image file.' },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const base64Data = Buffer.from(bytes).toString('base64');
    const mimeType = file.type || 'image/png';

    const ai = new GoogleGenAI({ apiKey });

    const prompt = `Extract every book visible in this Goodreads shelf screenshot.
Return ONLY a valid JSON array of objects with these exact keys:
- "title": string (clean book title)
- "author": string (author name)
- "rating": number (integer 1 to 5 based on filled stars shown for that reader's rating; use 0 if unrated or no stars are filled)

Do not include markdown code fences or extra commentary.`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            { text: prompt },
          ],
        },
      ],
    });

    const rawText = (response.text ?? '').trim();
    const cleanedJson = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    const parsed = JSON.parse(cleanedJson);
    const books = Array.isArray(parsed)
      ? parsed
          .filter((item) => item && typeof item.title === 'string' && typeof item.author === 'string')
          .map((item) => ({
            title: item.title.trim(),
            author: item.author.trim(),
            rating: Math.min(5, Math.max(0, Math.round(Number(item.rating) || 0))),
          }))
      : [];

    return NextResponse.json({ books });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to extract books from image.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}