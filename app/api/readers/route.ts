import { NextRequest, NextResponse } from 'next/server';
import { Redis } from '@upstash/redis';

const redis = new Redis({
  url: process.env.KV_REST_API_URL!,
  token: process.env.KV_REST_API_TOKEN!,
});

const SHARED_READERS_KEY = 'book_matcher_shared_readers_v1';

interface SharedBook {
  title: string;
  author: string;
  rating: number;
}

interface SharedReaderProfile {
  name: string;
  books: SharedBook[];
  updatedAt: string;
}

const normalizeKey = (title: string, author: string) =>
  `${title.toLowerCase().trim()}::${author.toLowerCase().trim()}`;

export async function GET() {
  try {
    const readers = (await redis.get<SharedReaderProfile[]>(SHARED_READERS_KEY)) ?? [];
    return NextResponse.json({ readers });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load shared readers.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const requiredPasscode = process.env.FRIEND_PASSCODE?.trim();
    if (requiredPasscode) {
      const providedPasscode = String(body.passcode ?? '').trim();
      if (!providedPasscode || providedPasscode !== requiredPasscode) {
        return NextResponse.json(
          { error: 'Enter the valid friend passcode to share your shelf with the group.' },
          { status: 401 }
        );
      }
    }

    const name = String(body.name ?? '').trim();
    if (!name) {
      return NextResponse.json(
        { error: 'Please enter your name before sharing your shelf.' },
        { status: 400 }
      );
    }

    const rawBooks: unknown[] = Array.isArray(body.books) ? body.books : [];
    const incomingBooks: SharedBook[] = rawBooks
      .filter(
        (item): item is { title: string; author: string; rating?: unknown } =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as { title?: unknown }).title === 'string' &&
          typeof (item as { author?: unknown }).author === 'string'
      )
      .map((b) => ({
        title: b.title.trim(),
        author: b.author.trim(),
        rating: Math.min(5, Math.max(0, Math.round(Number(b.rating) || 0))),
      }));

    if (incomingBooks.length === 0) {
      return NextResponse.json(
        { error: 'No books provided to share.' },
        { status: 400 }
      );
    }

    const existing = (await redis.get<SharedReaderProfile[]>(SHARED_READERS_KEY)) ?? [];
    const idx = existing.findIndex(
      (r: SharedReaderProfile) => r.name.toLowerCase() === name.toLowerCase()
    );

    const updatedList = [...existing];
    if (idx >= 0) {
      const mergedMap = new Map<string, SharedBook>();
      updatedList[idx].books.forEach((b: SharedBook) =>
        mergedMap.set(normalizeKey(b.title, b.author), b)
      );
      incomingBooks.forEach((b: SharedBook) =>
        mergedMap.set(normalizeKey(b.title, b.author), b)
      );
      updatedList[idx] = {
        name,
        books: Array.from(mergedMap.values()),
        updatedAt: new Date().toISOString(),
      };
    } else {
      updatedList.push({
        name,
        books: incomingBooks,
        updatedAt: new Date().toISOString(),
      });
    }

    await redis.set(SHARED_READERS_KEY, updatedList);
    return NextResponse.json({ readers: updatedList });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save shared reader.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}