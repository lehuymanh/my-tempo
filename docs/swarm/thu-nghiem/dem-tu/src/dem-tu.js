// Word counting for TOEIC Writing answers.

/** Number of words in `text`. */
export function countWords(text) {
  if (text === '') return 0;
  return text.split(' ').length;
}

// TOEIC Writing question 8 (opinion essay): ETS asks for at least 300 words.
export const ESSAY_MIN_WORDS = 300;
