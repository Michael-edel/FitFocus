/** Server-owned profile fields. Account data must never be transferred based on email equality. */
export function withProtectedFields(
  user: { sub: string; email?: string; name?: string; picture?: string },
  profile: Record<string, unknown>,
) {
  const plan = String(profile.plan || "free");
  const normalizedPlan = plan === "pro" || plan === "family" ? plan : "free";
  return {
    ...profile,
    id: user.sub,
    googleSub: user.sub,
    email: user.email,
    name: typeof profile.name === "string" && profile.name.trim().length ? profile.name : (user.name ?? "Пользователь"),
    picture: profile.picture ?? user.picture,
    plan: normalizedPlan,
    planTier: normalizedPlan === "free" ? "free" : "pro",
    version: typeof profile.version === "number" ? profile.version : Number(profile.version || 1),
  };
}
