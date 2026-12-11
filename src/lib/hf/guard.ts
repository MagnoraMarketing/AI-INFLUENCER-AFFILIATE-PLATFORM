// Gratis-vagt for Hugging Face. Ren funktion (testbar). Systemet må ALDRIG kunne bruge penge:
// - kontoen må ikke have en betalingsmetode (canPay=false) → HF kan ikke opkræve ekstra GPU-tid
// - nødstop, dagligt loft og kvote-pause respekteres
export interface HfGuardInput {
  tokenPresent: boolean;
  account: { name: string; isPro: boolean; canPay: boolean } | null;
  accountError?: string | null;
  emergencyStop: boolean;
  runsLast24h: number;
  maxRunsPerDay: number;
  quotaWaitUntil: string | null;
  paidBudget: number;
  now?: number;
}

export interface HfGuardDecision {
  allowed: boolean;
  label: string;
  reasons: string[];
  /** Status et job skal parkeres i når det ikke må køre. */
  parkStatus: "BLOCKED" | "WAITING_FOR_FREE_GENERATION" | null;
}

export const FREE_LABEL = "GRATIS – Hugging Face ZeroGPU";

export function evaluateHfGuard(i: HfGuardInput): HfGuardDecision {
  const now = i.now ?? Date.now();
  if (i.paidBudget !== 0) return { allowed: false, label: "BLOCKED – BUDGET", reasons: ["Betalt budget skal være 0."], parkStatus: "BLOCKED" };
  if (i.emergencyStop) return { allowed: false, label: "BLOCKED – NØDSTOP", reasons: ["Nødstop er aktivt."], parkStatus: "BLOCKED" };
  if (!i.tokenPresent) return { allowed: false, label: "BLOCKED – IKKE FORBUNDET", reasons: ["Hugging Face er ikke forbundet. Indsæt dit gratis token under Video & AI."], parkStatus: "BLOCKED" };
  if (!i.account) {
    return { allowed: false, label: "VENTER – KONTO IKKE VERIFICERET", reasons: [i.accountError ?? "Kunne ikke verificere Hugging Face-kontoen."], parkStatus: "WAITING_FOR_FREE_GENERATION" };
  }
  if (i.account.canPay) {
    return {
      allowed: false,
      label: "BLOCKED – KONTO KAN BETALE",
      reasons: ["Hugging Face-kontoen har en betalingsmetode. For at garantere 0 kr. bruges kun konti uden betalingsmetode. Fjern betalingskortet på huggingface.co/settings/billing."],
      parkStatus: "BLOCKED",
    };
  }
  if (i.quotaWaitUntil && new Date(i.quotaWaitUntil).getTime() > now) {
    return { allowed: false, label: "VENTER – DAGENS GRATIS KVOTE BRUGT", reasons: [`Gratis GPU-kvote er brugt. Fortsætter automatisk efter ${new Date(i.quotaWaitUntil).toISOString()}.`], parkStatus: "WAITING_FOR_FREE_GENERATION" };
  }
  if (i.runsLast24h >= i.maxRunsPerDay) {
    return { allowed: false, label: "VENTER – DAGLIGT LOFT NÅET", reasons: [`${i.runsLast24h} af ${i.maxRunsPerDay} GPU-kald brugt de seneste 24 timer.`], parkStatus: "WAITING_FOR_FREE_GENERATION" };
  }
  return { allowed: true, label: FREE_LABEL, reasons: [`Konto ${i.account.name}: ingen betalingsmetode – kan ikke opkræves.`], parkStatus: null };
}
