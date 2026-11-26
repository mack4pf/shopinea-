export function zenadErrorMessage(value: unknown, fallback: string): string {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (value && typeof value === "object") {
        const error = value as { message?: unknown; issues?: unknown; error?: unknown };
        if (typeof error.message === "string" && error.message.trim()) return error.message.trim();
        if (typeof error.error === "string" && error.error.trim()) return error.error.trim();
        if (Array.isArray(error.issues)) {
            const messages = error.issues
                .map((issue) => issue && typeof issue === "object" ? (issue as { message?: unknown }).message : null)
                .filter((message): message is string => typeof message === "string" && !!message.trim());
            if (messages.length) return messages.join(" ");
        }
    }
    return fallback;
}
