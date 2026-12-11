'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Papa from 'papaparse';

interface BookRow {
  id: string;
  title: string;
  author: string;
  isbn13: string;
  myRating: number;
  pages: number;
  dateAdded: string;
  dateRead: string;
  shelf: string;
}

interface ExtractedBook {
  title: string;
  author: string;
  rating: number;
}

interface FriendProfile {
  name: string;
  books: ExtractedBook[];
}

interface SharedBookComparison {
  title: string;
  author: string;
  myRating: number;
  friendRating: number;
  diff: number;
}

interface FriendRecommendation {
  title: string;
  author: string;
  friendRating: number;
  onMyTbr: boolean;
}

interface TwinMatchResult {
  name: string;
  totalFriendBooks: number;
  ratedFriendBooks: number;
  twinScore: number | null;
  sharedRatedBooks: SharedBookComparison[];
  sharedAuthors: string[];
  topPicksForYou: FriendRecommendation[];
}

interface DisappointmentRisk {
  score: number;
  level: 'High Risk' | 'Moderate Risk' | 'Low Risk';
  reasons: string[];
}

type SortOption = 'newest' | 'oldest' | 'shortest' | 'risk';
type ActiveTab = 'tbr' | 'rated';
type TbrFilter = 'all' | 'disappointments';

const STORAGE_KEY = 'book_matcher_reader_profiles_v1';
const PASSCODE_STORAGE_KEY = 'book_matcher_friend_passcode_v1';

const normalizeTitle = (raw: string) =>
  raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/^book review:\s*/i, '')
    .replace(/,\s*by\s+.*$/i, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeAuthor = (raw: string) =>
  raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export default function GoodreadsUploader() {
  const [ratedBooks, setRatedBooks] = useState<BookRow[]>([]);
  const [tbrBooks, setTbrBooks] = useState<BookRow[]>([]);
  const [fileName, setFileName] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [activeTab, setActiveTab] = useState<ActiveTab>('tbr');
  const [tbrFilter, setTbrFilter] = useState<TbrFilter>('all');
  const [starFilter, setStarFilter] = useState<number | 'all'>('all');

  // Friend / Reader extraction state
  const [friendName, setFriendName] = useState<string>('');
  const [passcode, setPasscode] = useState<string>('');
  const [screenshotFileName, setScreenshotFileName] = useState<string>('');
  const [extractingImage, setExtractingImage] = useState<boolean>(false);
  const [imageError, setImageError] = useState<string>('');
  const [draftBooks, setDraftBooks] = useState<ExtractedBook[]>([]);
  const [friendProfiles, setFriendProfiles] = useState<FriendProfile[]>([]);
  const [storageReady, setStorageReady] = useState<boolean>(false);

  // Load saved reader profiles and passcode from localStorage on mount
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setFriendProfiles(parsed);
        }
      }
      const savedCode = window.localStorage.getItem(PASSCODE_STORAGE_KEY);
      if (savedCode) {
        setPasscode(savedCode);
      }
    } catch {
      // Ignore malformed storage entries
    } finally {
      setStorageReady(true);
    }
  }, []);

  // Save reader profiles to localStorage whenever they change
  useEffect(() => {
    if (!storageReady) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(friendProfiles));
    } catch {
      // Ignore storage quota errors
    }
  }, [friendProfiles, storageReady]);

  // Save passcode to localStorage whenever it changes
  useEffect(() => {
    if (!storageReady) return;
    try {
      window.localStorage.setItem(PASSCODE_STORAGE_KEY, passcode);
    } catch {
      // Ignore storage quota errors
    }
  }, [passcode, storageReady]);

  const cleanIsbn = (raw?: string) => {
    if (!raw) return '';
    return raw.replace(/[="]/g, '').trim();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setError('');

    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const rated: BookRow[] = [];
        const tbr: BookRow[] = [];

        results.data.forEach((row, index) => {
          const title = row['Title']?.trim() ?? '';
          const author = row['Author']?.trim() ?? '';
          if (!title || !author) return;

          const myRating = parseFloat(row['My Rating'] ?? '0') || 0;
          const pages = parseInt(row['Number of Pages'] ?? '0', 10) || 0;
          const dateAdded = row['Date Added']?.trim() ?? '';
          const dateRead = row['Date Read']?.trim() ?? '';
          const shelf = (row['Exclusive Shelf'] ?? '').trim().toLowerCase();
          const isbn13 = cleanIsbn(row['ISBN13']) || cleanIsbn(row['ISBN']);
          const id = row['Book Id']?.trim() || `${title}-${author}-${index}`;

          const book: BookRow = {
            id,
            title,
            author,
            isbn13,
            myRating,
            pages,
            dateAdded,
            dateRead,
            shelf,
          };

          if (myRating > 0) {
            rated.push(book);
          } else if (shelf === 'to-read') {
            tbr.push(book);
          }
        });

        if (rated.length === 0 && tbr.length === 0) {
          setError('No rated or To-Read books found. Make sure you uploaded a Goodreads library export CSV.');
        }

        setRatedBooks(rated);
        setTbrBooks(tbr);
      },
      error: (err) => {
        setError(`Could not read CSV: ${err.message}`);
      },
    });
  };

  const mergeReaderBooks = (readerName: string, booksToMerge: ExtractedBook[]) => {
    const cleanName = readerName.trim() || `Reader ${friendProfiles.length + 1}`;
    if (booksToMerge.length === 0) return;

    setFriendProfiles((prev) => {
      const existingIdx = prev.findIndex(
        (p) => p.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (existingIdx >= 0) {
        const updated = [...prev];
        const mergedMap = new Map<string, ExtractedBook>();
        updated[existingIdx].books.forEach((b) =>
          mergedMap.set(`${normalizeTitle(b.title)}::${normalizeAuthor(b.author)}`, b)
        );
        booksToMerge.forEach((b) =>
          mergedMap.set(`${normalizeTitle(b.title)}::${normalizeAuthor(b.author)}`, b)
        );
        updated[existingIdx] = {
          name: cleanName,
          books: Array.from(mergedMap.values()),
        };
        return updated;
      }
      return [...prev, { name: cleanName, books: booksToMerge }];
    });
  };

  const handleReaderCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImageError('');
    const defaultNameFromFile = file.name
      .replace(/\.csv$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    const targetName = friendName.trim() || defaultNameFromFile || `Reader ${friendProfiles.length + 1}`;

    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const extracted: ExtractedBook[] = [];
        results.data.forEach((row) => {
          const title = row['Title']?.trim() ?? '';
          const author = row['Author']?.trim() ?? '';
          if (!title || !author) return;
          const rating = parseFloat(row['My Rating'] ?? '0') || 0;
          extracted.push({ title, author, rating });
        });

        if (extracted.length === 0) {
          setImageError('No books found in that reader CSV.');
        } else {
          mergeReaderBooks(targetName, extracted);
          setFriendName('');
        }
        e.target.value = '';
      },
      error: (err) => {
        setImageError(`Could not read reader CSV: ${err.message}`);
        e.target.value = '';
      },
    });
  };

  const handleScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setScreenshotFileName(file.name);
    setImageError('');
    setExtractingImage(true);

    try {
      const formData = new FormData();
      formData.append('image', file);
      formData.append('passcode', passcode);

      const res = await fetch('/api/extract-shelf', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        setImageError(data.error || 'Could not extract books from screenshot.');
        setExtractingImage(false);
        return;
      }

      const incoming: ExtractedBook[] = Array.isArray(data.books) ? data.books : [];
      if (incoming.length === 0) {
        setImageError('No books could be read from that screenshot. Try a clearer or closer shelf view.');
      } else {
        setDraftBooks((prev) => [...prev, ...incoming]);
      }
    } catch {
      setImageError('Network error while reading screenshot.');
    } finally {
      setExtractingImage(false);
      e.target.value = '';
    }
  };

  const updateDraftRating = (index: number, newRating: number) => {
    setDraftBooks((prev) =>
      prev.map((book, idx) => (idx === index ? { ...book, rating: newRating } : book))
    );
  };

  const removeDraftBook = (index: number) => {
    setDraftBooks((prev) => prev.filter((_, idx) => idx !== index));
  };

  const saveFriendProfile = () => {
    if (draftBooks.length === 0) return;
    mergeReaderBooks(friendName, draftBooks);
    setDraftBooks([]);
    setScreenshotFileName('');
  };

  const removeFriendProfile = (nameToRemove: string) => {
    setFriendProfiles((prev) => prev.filter((p) => p.name !== nameToRemove));
  };

  const clearAllFriendProfiles = () => {
    setFriendProfiles([]);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const tasteProfile = useMemo(() => {
    if (ratedBooks.length === 0) return null;

    const totalScore = ratedBooks.reduce((sum, b) => sum + b.myRating, 0);
    const average = totalScore / ratedBooks.length;

    const counts: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    const authorStats: Record<string, { count: number; total: number }> = {};

    ratedBooks.forEach((b) => {
      const rounded = Math.min(5, Math.max(1, Math.round(b.myRating)));
      counts[rounded] = (counts[rounded] ?? 0) + 1;

      if (!authorStats[b.author]) {
        authorStats[b.author] = { count: 0, total: 0 };
      }
      authorStats[b.author].count += 1;
      authorStats[b.author].total += b.myRating;
    });

    const topAuthors = Object.entries(authorStats)
      .filter(([, stats]) => stats.count >= 2)
      .map(([author, stats]) => ({
        author,
        count: stats.count,
        avg: stats.total / stats.count,
      }))
      .sort((a, b) => b.avg - a.avg || b.count - a.count)
      .slice(0, 5);

    let graderLabel = 'Balanced Rater';
    if (average >= 4.2) graderLabel = 'Generous Reviewer';
    else if (average <= 3.5) graderLabel = 'Tough Grader';

    return {
      average,
      counts,
      topAuthors,
      graderLabel,
      fiveStarPct: Math.round((counts[5] / ratedBooks.length) * 100),
    };
  }, [ratedBooks]);

  const twinMatches = useMemo<TwinMatchResult[]>(() => {
    if (friendProfiles.length === 0) return [];

    const myRatedByTitle = new Map<string, BookRow>();
    const myAuthors = new Set<string>();
    ratedBooks.forEach((b) => {
      const normT = normalizeTitle(b.title);
      if (normT) myRatedByTitle.set(normT, b);
      const normA = normalizeAuthor(b.author);
      if (normA) myAuthors.add(normA);
    });

    const myTbrByTitle = new Set<string>();
    tbrBooks.forEach((b) => {
      const normT = normalizeTitle(b.title);
      if (normT) myTbrByTitle.add(normT);
    });

    return friendProfiles
      .map((friend) => {
        const sharedRatedBooks: SharedBookComparison[] = [];
        const sharedAuthorSet = new Set<string>();
        const topPicksForYou: FriendRecommendation[] = [];

        friend.books.forEach((fb) => {
          const normT = normalizeTitle(fb.title);
          const normA = normalizeAuthor(fb.author);

          if (normA && myAuthors.has(normA)) {
            sharedAuthorSet.add(fb.author);
          }

          const myMatch = normT ? myRatedByTitle.get(normT) : undefined;
          if (myMatch) {
            if (fb.rating > 0) {
              sharedRatedBooks.push({
                title: myMatch.title,
                author: myMatch.author,
                myRating: myMatch.myRating,
                friendRating: fb.rating,
                diff: Math.abs(myMatch.myRating - fb.rating),
              });
            }
          } else if (fb.rating >= 4) {
            topPicksForYou.push({
              title: fb.title,
              author: fb.author,
              friendRating: fb.rating,
              onMyTbr: normT ? myTbrByTitle.has(normT) : false,
            });
          }
        });

        let twinScore: number | null = null;
        if (sharedRatedBooks.length > 0) {
          const similaritySum = sharedRatedBooks.reduce((sum, item) => {
            const closeness = Math.max(0, 1 - item.diff / 4);
            return sum + closeness;
          }, 0);
          twinScore = Math.round((similaritySum / sharedRatedBooks.length) * 100);
        }

        topPicksForYou.sort(
          (a, b) =>
            Number(b.onMyTbr) - Number(a.onMyTbr) || b.friendRating - a.friendRating
        );

        return {
          name: friend.name,
          totalFriendBooks: friend.books.length,
          ratedFriendBooks: friend.books.filter((b) => b.rating > 0).length,
          twinScore,
          sharedRatedBooks,
          sharedAuthors: Array.from(sharedAuthorSet),
          topPicksForYou,
        };
      })
      .sort((a, b) => (b.twinScore ?? -1) - (a.twinScore ?? -1));
  }, [friendProfiles, ratedBooks, tbrBooks]);

  const disappointmentRisks = useMemo(() => {
    const map = new Map<string, DisappointmentRisk>();
    if (friendProfiles.length === 0) return map;

    const twinScoreByReader = new Map<string, number | null>();
    twinMatches.forEach((m) => twinScoreByReader.set(m.name.toLowerCase(), m.twinScore));

    interface ReaderMissSignal {
      readerName: string;
      rating: number;
      twinScore: number | null;
      weightedRisk: number;
    }

    const missesByTitle = new Map<string, ReaderMissSignal[]>();

    friendProfiles.forEach((profile) => {
      const twinScore = twinScoreByReader.get(profile.name.toLowerCase()) ?? null;
      const similarityMultiplier =
        twinScore !== null ? Math.max(0.25, twinScore / 100) : 0.6;

      profile.books.forEach((fb) => {
        if (fb.rating <= 0) return;

        const isLowRating =
          fb.rating <= 2 || (fb.rating === 3 && twinScore !== null && twinScore >= 75);
        if (!isLowRating) return;

        const normT = normalizeTitle(fb.title);
        if (!normT) return;

        const baseSeverity = fb.rating === 1 ? 100 : fb.rating === 2 ? 80 : 50;
        const weightedRisk = Math.round(baseSeverity * similarityMultiplier);

        const existing = missesByTitle.get(normT) ?? [];
        existing.push({
          readerName: profile.name,
          rating: fb.rating,
          twinScore,
          weightedRisk,
        });
        missesByTitle.set(normT, existing);
      });
    });

    tbrBooks.forEach((book) => {
      const normT = normalizeTitle(book.title);
      const signals = normT ? missesByTitle.get(normT) ?? [] : [];
      if (signals.length === 0) return;

      signals.sort((a, b) => b.weightedRisk - a.weightedRisk);
      const topSignal = signals[0];
      const extraSignalsBonus = Math.min(20, (signals.length - 1) * 10);
      const totalScore = Math.min(100, topSignal.weightedRisk + extraSignalsBonus);

      if (totalScore < 35) return;

      const reasons = signals.map((s) =>
        s.twinScore !== null
          ? `${s.readerName} (${s.twinScore}% Twin Match) rated ${s.rating}★`
          : `${s.readerName} rated ${s.rating}★`
      );

      let level: DisappointmentRisk['level'] = 'Low Risk';
      if (totalScore >= 65) level = 'High Risk';
      else if (totalScore >= 35) level = 'Moderate Risk';

      map.set(book.id, {
        score: totalScore,
        level,
        reasons,
      });
    });

    return map;
  }, [tbrBooks, friendProfiles, twinMatches]);

  const likelyDisappointmentsCount = disappointmentRisks.size;

  const filteredAndSortedTbr = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = tbrBooks.filter((b) => {
      const matchesQuery =
        !q ||
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q);
      if (!matchesQuery) return false;

      if (tbrFilter === 'disappointments') {
        return disappointmentRisks.has(b.id);
      }
      return true;
    });

    if (sortBy === 'newest') {
      filtered.sort((a, b) => b.dateAdded.localeCompare(a.dateAdded));
    } else if (sortBy === 'oldest') {
      filtered.sort((a, b) => a.dateAdded.localeCompare(b.dateAdded));
    } else if (sortBy === 'shortest') {
      filtered.sort((a, b) => {
        if (!a.pages) return 1;
        if (!b.pages) return -1;
        return a.pages - b.pages;
      });
    } else if (sortBy === 'risk') {
      filtered.sort(
        (a, b) =>
          (disappointmentRisks.get(b.id)?.score ?? 0) -
          (disappointmentRisks.get(a.id)?.score ?? 0)
      );
    }

    return filtered;
  }, [tbrBooks, searchQuery, sortBy, tbrFilter, disappointmentRisks]);

  const filteredRated = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ratedBooks
      .filter((b) => {
        const matchesStar =
          starFilter === 'all' || Math.round(b.myRating) === starFilter;
        const matchesQuery =
          !q ||
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q);
        return matchesStar && matchesQuery;
      })
      .sort((a, b) => b.myRating - a.myRating || b.dateRead.localeCompare(a.dateRead));
  }, [ratedBooks, searchQuery, starFilter]);

  const getCplUrl = (book: { title: string; author: string }) => {
    const query = encodeURIComponent(`${book.title} ${book.author}`);
    return `https://chipublib.bibliocommons.com/v2/search?query=${query}&searchType=smart`;
  };

  const getLibbyUrl = (book: { title: string; author: string }) => {
    const query = encodeURIComponent(`${book.title} ${book.author}`);
    return `https://libbyapp.com/search/chipublib/search/query-${query}/page-1`;
  };

  return (
    <div className="mx-auto max-w-3xl px-4">
      <div className="rounded-2xl border border-stone-200 bg-stone-50 p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-stone-900">Book Matcher</h1>
        <p className="mt-1 text-sm text-stone-600">
          Upload your Goodreads library export CSV to explore your taste profile, match Reader Twins, and spot likely To-Read disappointments based on readers like you.
        </p>

        <label className="mt-5 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-stone-300 bg-white px-4 py-6 text-center transition hover:border-amber-600">
          <span className="text-sm font-semibold text-amber-700">
            Select Your Goodreads CSV File
          </span>
          <span className="mt-1 text-xs text-stone-500">
            {fileName ? `Loaded: ${fileName}` : 'goodreads_library_export.csv'}
          </span>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileUpload}
            className="hidden"
          />
        </label>

        {error && (
          <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}

        {(ratedBooks.length > 0 || tbrBooks.length > 0) && (
          <div className="mt-6 space-y-5">
            {/* Summary Stats */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-stone-500">
                  Rated Books
                </p>
                <p className="mt-1 text-2xl font-bold text-stone-900">
                  {ratedBooks.length}
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-stone-500">
                  To-Read Shelf
                </p>
                <p className="mt-1 text-2xl font-bold text-stone-900">
                  {tbrBooks.length}
                </p>
              </div>
              {tasteProfile && (
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-stone-500">
                    Your Avg Rating
                  </p>
                  <p className="mt-1 text-2xl font-bold text-amber-700">
                    ★ {tasteProfile.average.toFixed(2)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-stone-500">
                    {tasteProfile.graderLabel}
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setActiveTab('tbr');
                  setTbrFilter((prev) =>
                    prev === 'disappointments' ? 'all' : 'disappointments'
                  );
                }}
                className={`rounded-xl border p-4 text-left transition ${
                  tbrFilter === 'disappointments'
                    ? 'border-rose-400 bg-rose-50'
                    : 'border-stone-200 bg-white hover:border-rose-300'
                }`}
              >
                <p className="text-xs font-medium uppercase tracking-wide text-rose-700">
                  Twin Misses
                </p>
                <p className="mt-1 text-2xl font-bold text-rose-800">
                  {likelyDisappointmentsCount}
                </p>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  {tbrFilter === 'disappointments'
                    ? 'Showing flagged TBR'
                    : friendProfiles.length === 0
                    ? 'Add readers below'
                    : 'Click to filter'}
                </p>
              </button>
            </div>

            {/* Personal Taste Profile Card */}
            {tasteProfile && (
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-stone-900">
                    Your Taste Profile
                  </h2>
                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                    {tasteProfile.fiveStarPct}% 5-Star Reads
                  </span>
                </div>

                <div className="mt-4 grid gap-6 sm:grid-cols-2">
                  {/* Star Breakdown */}
                  <div className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-stone-500">
                      Rating Breakdown
                    </p>
                    {[5, 4, 3, 2, 1].map((star) => {
                      const count = tasteProfile.counts[star] ?? 0;
                      const pct = Math.round((count / ratedBooks.length) * 100);
                      return (
                        <div key={star} className="flex items-center gap-2 text-xs">
                          <span className="w-8 font-medium text-stone-700">
                            {star} ★
                          </span>
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-stone-100">
                            <div
                              className="h-full rounded-full bg-amber-600"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="w-14 text-right text-stone-500">
                            {count} ({pct}%)
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Top Authors */}
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-stone-500">
                      Top Rated Authors (2+ Books)
                    </p>
                    {tasteProfile.topAuthors.length > 0 ? (
                      <ul className="mt-2 divide-y divide-stone-100 text-xs">
                        {tasteProfile.topAuthors.map((item) => (
                          <li
                            key={item.author}
                            className="flex items-center justify-between py-1.5"
                          >
                            <span className="truncate font-medium text-stone-800">
                              {item.author}
                            </span>
                            <span className="ml-2 shrink-0 text-stone-500">
                              ★ {item.avg.toFixed(2)} ({item.count})
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs text-stone-500">
                        Rate at least 2 books by the same author to see favorites here.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Friend / Reader Shelf Collector */}
            <div className="rounded-xl border border-stone-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-stone-900">
                  Add Friend or Reader Shelf
                </h2>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-stone-500">
                    {friendProfiles.length} saved reader{friendProfiles.length === 1 ? '' : 's'} (auto-saved)
                  </span>
                  {friendProfiles.length > 0 && (
                    <button
                      type="button"
                      onClick={clearAllFriendProfiles}
                      className="text-xs font-medium text-rose-700 hover:underline"
                    >
                      Clear all
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-xs text-stone-500">
                Enter a reader&apos;s name and upload either a Goodreads shelf screenshot (PNG/JPG) or a Goodreads export CSV. Saved readers stay stored in this browser.
              </p>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={friendName}
                  onChange={(e) => setFriendName(e.target.value)}
                  placeholder="Reader's name (e.g., Pam)"
                  className="rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none"
                />
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Friend passcode (for screenshots)"
                  className="rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none"
                />
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-center rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:border-amber-600">
                  <span>
                    {extractingImage
                      ? 'Reading screenshot...'
                      : screenshotFileName
                      ? 'Add Screenshot'
                      : 'Upload Screenshot (PNG/JPG)'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleScreenshotUpload}
                    disabled={extractingImage}
                    className="hidden"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-center rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-800 transition hover:border-amber-600 hover:text-amber-800">
                  <span>Upload Reader CSV</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleReaderCsvUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {imageError && (
                <p className="mt-3 rounded-lg bg-red-50 p-2.5 text-xs text-red-700">
                  {imageError}
                </p>
              )}

              {draftBooks.length > 0 && (
                <div className="mt-4 rounded-lg border border-stone-200 bg-stone-50 p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-stone-800">
                      Extracted Books ({draftBooks.length}) — verify ratings before saving:
                    </p>
                    <button
                      type="button"
                      onClick={saveFriendProfile}
                      className="rounded-lg bg-amber-700 px-3 py-1 text-xs font-semibold text-white transition hover:bg-amber-800"
                    >
                      Save Reader Profile
                    </button>
                  </div>

                  <ul className="mt-2 max-h-60 divide-y divide-stone-200 overflow-y-auto text-xs">
                    {draftBooks.map((b, idx) => (
                      <li
                        key={`${b.title}-${idx}`}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-stone-900">{b.title}</p>
                          <p className="truncate text-stone-500">{b.author}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <select
                            value={b.rating}
                            onChange={(e) => updateDraftRating(idx, Number(e.target.value))}
                            className="rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-800"
                          >
                            <option value={0}>Unrated (0)</option>
                            <option value={1}>1 ★</option>
                            <option value={2}>2 ★</option>
                            <option value={3}>3 ★</option>
                            <option value={4}>4 ★</option>
                            <option value={5}>5 ★</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => removeDraftBook(idx)}
                            className="rounded px-1.5 py-1 text-stone-400 hover:bg-stone-200 hover:text-stone-700"
                            title="Remove book"
                          >
                            ✕
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {friendProfiles.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {friendProfiles.map((profile) => (
                    <span
                      key={profile.name}
                      className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-medium text-stone-800"
                    >
                      {profile.name} ({profile.books.length} books)
                      <button
                        type="button"
                        onClick={() => removeFriendProfile(profile.name)}
                        className="text-stone-400 hover:text-stone-700"
                        title={`Remove ${profile.name}`}
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Reader Twin Matches Card */}
            {twinMatches.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-stone-900">
                    Reader Twin Matches
                  </h2>
                  <span className="text-xs text-stone-500">
                    Compared against your {ratedBooks.length} rated books
                  </span>
                </div>

                <div className="mt-4 space-y-4">
                  {twinMatches.map((match) => (
                    <div
                      key={match.name}
                      className="rounded-xl border border-stone-200 bg-stone-50 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-stone-900">
                            {match.name}
                          </h3>
                          <p className="text-xs text-stone-500">
                            {match.totalFriendBooks} shelf books ({match.ratedFriendBooks} rated) •{' '}
                            {match.sharedRatedBooks.length} shared rated book
                            {match.sharedRatedBooks.length === 1 ? '' : 's'}
                          </p>
                        </div>

                        {match.twinScore !== null ? (
                          <span className="rounded-full bg-amber-700 px-3 py-1 text-xs font-bold text-white">
                            {match.twinScore}% Twin Match
                          </span>
                        ) : (
                          <span className="rounded-full bg-stone-200 px-3 py-1 text-xs font-medium text-stone-700">
                            Add more books for overlap
                          </span>
                        )}
                      </div>

                      {match.sharedRatedBooks.length > 0 && (
                        <div className="mt-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                            Shared Rated Books
                          </p>
                          <ul className="mt-1.5 divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white px-3 text-xs">
                            {match.sharedRatedBooks.map((sb) => (
                              <li
                                key={sb.title}
                                className="flex items-center justify-between gap-2 py-2"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-medium text-stone-900">
                                    {sb.title}
                                  </p>
                                  <p className="truncate text-stone-500">{sb.author}</p>
                                </div>
                                <div className="shrink-0 text-right">
                                  <span className="font-semibold text-amber-800">
                                    You: {sb.myRating}★
                                  </span>{' '}
                                  <span className="text-stone-400">•</span>{' '}
                                  <span className="font-semibold text-stone-700">
                                    {match.name}: {sb.friendRating}★
                                  </span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {match.sharedAuthors.length > 0 && (
                        <p className="mt-2.5 text-xs text-stone-600">
                          <span className="font-semibold">Shared authors:</span>{' '}
                          {match.sharedAuthors.join(', ')}
                        </p>
                      )}

                      {match.topPicksForYou.length > 0 && (
                        <div className="mt-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                            {match.name}&apos;s 4–5★ Picks You Haven&apos;t Read
                          </p>
                          <ul className="mt-1.5 divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white px-3 text-xs">
                            {match.topPicksForYou.map((pick) => (
                              <li
                                key={pick.title}
                                className="flex flex-col justify-between gap-2 py-2 sm:flex-row sm:items-center"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-stone-900">
                                    {pick.title}{' '}
                                    {pick.onMyTbr && (
                                      <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                        On Your TBR!
                                      </span>
                                    )}
                                  </p>
                                  <p className="truncate text-stone-500">
                                    {pick.author} • {match.name} rated {pick.friendRating}★
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <a
                                    href={getCplUrl(pick)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded border border-stone-300 bg-stone-50 px-2 py-0.5 text-[11px] font-medium text-stone-800 hover:border-amber-600 hover:text-amber-700"
                                  >
                                    CPL ↗
                                  </a>
                                  <a
                                    href={getLibbyUrl(pick)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded border border-stone-300 bg-stone-50 px-2 py-0.5 text-[11px] font-medium text-stone-800 hover:border-amber-600 hover:text-amber-700"
                                  >
                                    Libby ↗
                                  </a>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Shelf Switcher & Book List */}
            <div className="rounded-xl border border-stone-200 bg-white p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('tbr');
                      setTbrFilter('all');
                    }}
                    className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                      activeTab === 'tbr' && tbrFilter === 'all'
                        ? 'bg-stone-900 text-white'
                        : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    To-Read ({tbrBooks.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('tbr');
                      setTbrFilter('disappointments');
                    }}
                    className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                      activeTab === 'tbr' && tbrFilter === 'disappointments'
                        ? 'bg-rose-700 text-white'
                        : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
                    }`}
                  >
                    Likely Disappointments ({likelyDisappointmentsCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('rated')}
                    className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                      activeTab === 'rated'
                        ? 'bg-stone-900 text-white'
                        : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    Rated Books ({filteredRated.length})
                  </button>
                </div>

                {activeTab === 'tbr' ? (
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setSortBy('newest')}
                      className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                        sortBy === 'newest'
                          ? 'bg-amber-700 text-white'
                          : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                      }`}
                    >
                      Newest
                    </button>
                    <button
                      type="button"
                      onClick={() => setSortBy('oldest')}
                      className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                        sortBy === 'oldest'
                          ? 'bg-amber-700 text-white'
                          : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                      }`}
                    >
                      Oldest
                    </button>
                    <button
                      type="button"
                      onClick={() => setSortBy('shortest')}
                      className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                        sortBy === 'shortest'
                          ? 'bg-amber-700 text-white'
                          : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                      }`}
                    >
                      Shortest
                    </button>
                    <button
                      type="button"
                      onClick={() => setSortBy('risk')}
                      className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                        sortBy === 'risk'
                          ? 'bg-rose-700 text-white'
                          : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                      }`}
                    >
                      Riskiest
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1 text-xs">
                    {(['all', 5, 4, 3, 2, 1] as const).map((val) => (
                      <button
                        key={String(val)}
                        type="button"
                        onClick={() => setStarFilter(val)}
                        className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                          starFilter === val
                            ? 'bg-amber-700 text-white'
                            : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                        }`}
                      >
                        {val === 'all' ? 'All' : `${val} ★`}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title or author..."
                className="mt-3 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none"
              />

              {activeTab === 'tbr' ? (
                filteredAndSortedTbr.length === 0 && tbrFilter === 'disappointments' ? (
                  <p className="mt-4 rounded-lg bg-stone-50 p-4 text-center text-xs text-stone-600">
                    {friendProfiles.length === 0
                      ? 'No saved reader shelves yet. Upload screenshots or CSVs of friends or fellow readers above to see which of your To-Read books they rated poorly.'
                      : 'None of your saved taste-alike readers have given low ratings to books currently on your To-Read shelf.'}
                  </p>
                ) : (
                  <ul className="mt-4 max-h-[32rem] divide-y divide-stone-100 overflow-y-auto pr-1">
                    {filteredAndSortedTbr.map((book) => {
                      const risk = disappointmentRisks.get(book.id);
                      return (
                        <li
                          key={book.id}
                          className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-semibold text-stone-900">
                                {book.title}
                              </p>
                              {risk && (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                    risk.level === 'High Risk'
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-amber-100 text-amber-900'
                                  }`}
                                >
                                  {risk.level} ({risk.score})
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-stone-500">
                              {book.author}
                              {book.pages > 0 && ` • ${book.pages} pages`}
                              {book.dateAdded && ` • Added ${book.dateAdded}`}
                            </p>
                            {risk && risk.reasons.length > 0 && (
                              <p className="mt-1 text-[11px] font-medium text-rose-700">
                                {risk.reasons.join(' • ')}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <a
                              href={getCplUrl(book)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-800 transition hover:border-amber-600 hover:text-amber-700"
                            >
                              CPL Catalog ↗
                            </a>
                            <a
                              href={getLibbyUrl(book)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-800 transition hover:border-amber-600 hover:text-amber-700"
                            >
                              Libby ↗
                            </a>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : (
                <ul className="mt-4 max-h-[32rem] divide-y divide-stone-100 overflow-y-auto pr-1">
                  {filteredRated.map((book) => (
                    <li
                      key={book.id}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-stone-900">
                          {book.title}
                        </p>
                        <p className="text-xs text-stone-500">
                          {book.author}
                          {book.dateRead && ` • Read ${book.dateRead}`}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                        ★ {book.myRating.toFixed(1)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}