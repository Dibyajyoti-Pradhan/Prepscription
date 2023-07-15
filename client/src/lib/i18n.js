/**
 * Runtime Bengali helper. The app chrome stays English (the doctor reads it
 * fluently); Bengali only matters on patient-facing content. `translateDoseBN`
 * mirrors the server's dose translation so an auto-computed dose like
 * "5 ml 2 Times Daily x 5 Days" renders as "5 মিলি দিনে 2 বার, 5 দিন" in
 * Bengali mode. Hybrid output: Bengali words, Latin digits. Conservative —
 * anything that doesn't match a rule is left unchanged. Order matters (longer
 * phrases first).
 */
const DOSE_RULES_BN = [
  [/\bml\b/gi, 'মিলি'],
  [/\bOnce\s+Daily\b/gi, 'দিনে 1 বার'],
  [/\b1\s+Time\s+Daily\b/gi, 'দিনে 1 বার'],
  [/\b2\s+Times\s+Daily\b/gi, 'দিনে 2 বার'],
  [/\b3\s+Times\s+Daily\b/gi, 'দিনে 3 বার'],
  [/\b4\s+Times\s+Daily\b/gi, 'দিনে 4 বার'],
  [/\b5\s+Times\s+Daily\b/gi, 'দিনে 5 বার'],
  [/\bTwice\s+Daily\b/gi, 'দিনে 2 বার'],
  [/\bThrice\s+Daily\b/gi, 'দিনে 3 বার'],
  [/\bDaily\b/gi, 'দিনে 1 বার'],
  [/\bQDS\b/g, 'দিনে 4 বার'],
  [/\bTDS\b/g, 'দিনে 3 বার'],
  [/\bTID\b/g, 'দিনে 3 বার'],
  [/\bBID\b/g, 'দিনে 2 বার'],
  [/\bBD\b/g, 'দিনে 2 বার'],
  [/\bOD\b(?!\s*[/-])/g, 'দিনে 1 বার'],
  [/\bHS\b/g, 'ঘুমানোর আগে'],
  [/\bSOS\b/g, 'প্রয়োজনে'],
  [/\bStat\b/gi, 'তৎক্ষণাৎ'],
  [/\s*\bx\s+(\d+)\s+Days?\b/gi, ', $1 দিন'],
  [/\s*\bx\s+(\d+)\s+Months?\b/gi, ', $1 মাস'],
  [/\s*\bx\s+(\d+)\s+Weeks?\b/gi, ', $1 সপ্তাহ'],
  [/\bat\s+bedtime\b/gi, 'ঘুমানোর আগে'],
  [/\bbefore\s+food\b/gi, 'খাবারের আগে'],
  [/\bafter\s+food\b/gi, 'খাবারের পরে'],
  [/\bwith\s+food\b/gi, 'খাবারের সাথে'],
  [/\bbefore\s+meals?\b/gi, 'খাবারের আগে'],
  [/\bafter\s+meals?\b/gi, 'খাবারের পরে'],
  [/\b(\d+)\s+hourly\b/gi, '$1 ঘণ্টা অন্তর'],
  [/\bTab\b/gi, 'ট্যাব'],
  [/\bVials?\b/gi, 'ভায়াল'],
  [/\bAmps?\b/gi, 'অ্যাম্প'],
  [/\bSachets?\b/gi, 'স্যাশে'],
  [/\bPuffs?\b/gi, 'পাফ'],
  [/\bin divided doses\b/gi, 'ভাগ করে'],
  [/\bin each nostril\b/gi, 'নাকের প্রতিটি ছিদ্রে'],
  [/\bin affected ear\b/gi, 'আক্রান্ত কানে'],
  [/\bin affected eye\b/gi, 'আক্রান্ত চোখে'],
  [/\bnewborn\b/gi, 'নবজাতক'],
  [/\bmax\s+(\d+)\s+times?\b/gi, 'দিনে সর্বোচ্চ $1 বার'],
  [/\bmax\s+/gi, 'সর্বোচ্চ '],
  [/\bover\s+(\d+)\s+hours?\b/gi, '$1 ঘণ্টায়'],
  [/\btitrate\b/gi, 'প্রয়োজন মতো বাড়ান-কমান'],
  [/\bAfter every loose stool\b/gi, 'প্রতিবার পাতলা পায়খানার পরে'],
];

export function translateDoseBN(en) {
  if (!en || typeof en !== 'string') return '';
  let s = en;
  for (const [re, repl] of DOSE_RULES_BN) s = s.replace(re, repl);
  return s.replace(/\s{2,}/g, ' ').trim();
}
