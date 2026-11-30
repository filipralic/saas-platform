/** Subscription plans and the limits the API enforces per tenant. */
export const PLANS = {
  free: { label: 'Free', maxProjects: 3, maxMembers: 5 },
  pro: { label: 'Pro', maxProjects: 100, maxMembers: 50 },
} as const;
export type Plan = keyof typeof PLANS;
