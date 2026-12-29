// Server-side only: never import this from src/.
// Stripe customer IDs live in a table that only the service role can read.
// If that table can't be read or written we stop, because guessing would create
// duplicate Stripe customers.
const TABLE = "wavo_billing_customer_links";

export async function saveStripeCustomerId(admin, userId, customerId) {
  if (!userId) throw new Error("Billing user is missing");
  if (typeof customerId !== "string" || !customerId.startsWith("cus_")) {
    throw new Error("Invalid Stripe customer reference");
  }
  const { error } = await admin.from(TABLE).upsert(
    { user_id: userId, stripe_customer_id: customerId, updated_at: new Date().toISOString() },
    { onConflict: "user_id" },
  );
  if (error) {
    console.error("Stripe customer link write failed", error.code);
    throw new Error("Could not save your billing account. Please try again.");
  }
  return customerId;
}

// legacyId is profiles.stripe_customer_id, which is empty once the
// make_stripe_ids_private migration has run.
export async function getStripeCustomerId(admin, userId, legacyId = null) {
  if (!userId) throw new Error("Billing user is missing");
  const { data, error } = await admin
    .from(TABLE)
    .select("stripe_customer_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("Stripe customer link lookup failed", error.code);
    throw new Error("Billing is temporarily unavailable. Please try again.");
  }
  if (data?.stripe_customer_id) return data.stripe_customer_id;
  return legacyId ? saveStripeCustomerId(admin, userId, legacyId) : null;
}
