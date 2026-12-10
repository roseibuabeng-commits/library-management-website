/**
 * Reading recommendations — transparent, rule-based scoring over real library
 * data. This is NOT an AI service: the reasons are shown to the student so they
 * can see exactly why a title was suggested.
 *
 * Signals: stated interests → previously borrowed categories → popularity →
 * current availability → staff featured picks.
 */
import { num } from '../core/util.js';

export const INTEREST_OPTIONS = [
  'Fiction', 'Literature', 'Drama', 'Poetry', 'Folklore', 'Biography', 'History',
  'Science', 'Mathematics', 'ICT', 'Reference', 'Atlas', 'Dictionary',
  'Newspaper', 'Study Guide', 'Textbook', 'General', 'Career Guidance'
];

function bookCategories(book) {
  return [book.category, book.subject, ...(Array.isArray(book.tags) ? book.tags : [])]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());
}

/**
 * @param {{student: object, books: object[], loans: object[], reservations?: object[], limit?: number}} input
 * @returns {{book: object, score: number, reasons: string[]}[]}
 */
export function recommendBooks({ student, books = [], loans = [], reservations = [], limit = 6 }) {
  if (!student) return [];
  const interests = (student.interests || []).map((i) => String(i).toLowerCase());
  const borrowedBookIds = new Set(loans.filter((l) => l.studentUid === student.id || l.studentUid === student.uid).map((l) => l.bookId));
  const borrowedCategoryCount = new Map();
  for (const loan of loans) {
    if (loan.category) borrowedCategoryCount.set(loan.category, (borrowedCategoryCount.get(loan.category) || 0) + 1);
  }
  const reservedBookIds = new Set((reservations || []).filter((r) => ['pending', 'ready'].includes(r.status)).map((r) => r.bookId));
  const maxPopularity = Math.max(...books.map((b) => num(b.timesBorrowed)), 1);

  const scored = [];
  for (const book of books) {
    if (!book || book.status === 'archived') continue;
    if (borrowedBookIds.has(book.id)) continue;
    if (reservedBookIds.has(book.id)) continue;
    const categories = bookCategories(book);
    const reasons = [];
    let score = 0;

    const interestMatches = interests.filter((i) => categories.includes(i));
    if (interestMatches.length) {
      score += 3 * interestMatches.length;
      const label = interestMatches[0].replace(/\b\w/g, (c) => c.toUpperCase());
      reasons.push(`You chose ${label} as an interest`);
    }

    const categorySignal = borrowedCategoryCount.get(book.category);
    if (categorySignal) {
      score += Math.min(2, categorySignal);
      reasons.push(`You have borrowed ${book.category} before`);
    }

    if (num(book.availableCopies) > 0) {
      score += 1;
      reasons.push('Available on the shelf now');
    }

    const popularity = num(book.timesBorrowed) / maxPopularity;
    if (popularity > 0) {
      score += popularity * 1.5;
      if (popularity > 0.5) reasons.push('Popular with TSS students');
    }

    if (book.featured) {
      score += 1;
      reasons.push('Recommended by the library team');
    }

    if (score <= 0) continue;
    scored.push({ book, score: Math.round(score * 100) / 100, reasons: reasons.slice(0, 2) });
  }

  return scored
    .sort((a, b) => b.score - a.score || String(a.book.title).localeCompare(String(b.book.title)))
    .slice(0, limit);
}

/** Category options for the "update interests" control. */
export function interestOptionsFromBooks(books = []) {
  const fromData = new Set();
  for (const book of books) {
    if (book.category) fromData.add(book.category);
  }
  return Array.from(new Set([...INTEREST_OPTIONS, ...fromData])).sort((a, b) => a.localeCompare(b));
}
