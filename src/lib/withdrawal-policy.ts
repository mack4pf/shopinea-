export const DEFAULT_WITHDRAWAL_DAY = 31;

export function normalizeWithdrawalDay(value: unknown, fallback = DEFAULT_WITHDRAWAL_DAY): number {
    const day = Number(value);
    return Number.isInteger(day) && day >= 1 && day <= 31 ? day : fallback;
}

export function getEffectiveWithdrawalDay(day: number, date = new Date()): number {
    const lastDayOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    return Math.min(normalizeWithdrawalDay(day), lastDayOfMonth);
}

export function isWithdrawalDay(day: number, date = new Date()): boolean {
    return date.getDate() === getEffectiveWithdrawalDay(day, date);
}

export function getNextWithdrawalDate(day: number, date = new Date()): Date {
    const scheduledDate = new Date(date.getFullYear(), date.getMonth(), getEffectiveWithdrawalDay(day, date));
    if (isWithdrawalDay(day, date)) return scheduledDate;
    const nextMonth = new Date(date.getFullYear(), date.getMonth() + 1, 1);
    return new Date(nextMonth.getFullYear(), nextMonth.getMonth(), getEffectiveWithdrawalDay(day, nextMonth));
}

export function getWithdrawalDayLabel(day: number): string {
    const effectiveDay = normalizeWithdrawalDay(day);
    const suffix = effectiveDay % 100 >= 11 && effectiveDay % 100 <= 13
        ? "th"
        : effectiveDay % 10 === 1
            ? "st"
            : effectiveDay % 10 === 2
                ? "nd"
                : effectiveDay % 10 === 3
                    ? "rd"
                    : "th";
    return `${effectiveDay}${suffix}`;
}
