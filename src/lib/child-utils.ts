/** Calculate age string from birth date */
export function calculateAge(birthDate: string): string {
  const birth = new Date(birthDate);
  const now = new Date();
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  if (months < 0) {
    years--;
    months += 12;
  }
  if (now.getDate() < birth.getDate()) {
    months--;
    if (months < 0) {
      years--;
      months += 12;
    }
  }
  if (years > 0) {
    return months > 0 ? `${years} שנים ו-${months} חודשים` : `${years} שנים`;
  }
  return `${months} חודשים`;
}

/**
 * Check if child is a "maturity candidate" (ילד בשלות).
 * A child whose 6th birthday falls between September and December is marked
 * from September of the year they turn 5 until June of the year they turn 6.
 */
export function isMaturityCandidate(birthDate: string): boolean {
  const birth = new Date(birthDate);
  const birthMonth = birth.getMonth(); // 8=Sep ... 11=Dec
  if (birthMonth < 8 || birthMonth > 11) return false;

  const now = new Date();
  const yearTurns6 = birth.getFullYear() + 6;
  const yearTurns5 = yearTurns6 - 1;
  const windowStart = new Date(yearTurns5, 8, 1);
  const windowEnd = new Date(yearTurns6, 5, 30);
  return now >= windowStart && now <= windowEnd;
}
