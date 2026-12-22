import type { StoredDecision } from "@shipgate/core";

/**
 * Atlassian's user privacy guide asks every app that keeps account ids to report them once a
 * week, and to erase those of closed accounts. ShipGate keeps them with decisions only.
 */

/** Stands where the id of a closed account stood. It is shown as nobody and never reported. */
export const FORGOTTEN_ACCOUNT = "unknown";

export interface ArchivedDecision {
  readonly entryId: string;
  readonly decision: StoredDecision;
}

export interface DecisionArchivePort {
  /** Every request and exception of every version, however many pages storage needs for them. */
  listEveryDecision(): Promise<ArchivedDecision[]>;
  /** Does nothing when the entry was removed, or belongs to someone else by now. */
  forgetAccount(entryId: string, accountId: string): Promise<void>;
}

export interface ReportedAccount {
  accountId: string;
  updatedAt: string;
}

export interface AccountStatus {
  accountId: string;
  status: "updated" | "closed";
}

export interface PersonalDataPort {
  /** Answers only for the accounts Atlassian wants something done about. */
  reportAccounts(accounts: ReportedAccount[]): Promise<AccountStatus[]>;
}

export function createAccountReport(
  archive: DecisionArchivePort,
  personalData: PersonalDataPort,
): () => Promise<void> {
  return async () => {
    const entries = await archive.listEveryDecision();
    const accounts = listAccounts(entries);
    if (accounts.length === 0) {
      return;
    }
    // "updated" needs nothing: only the id is stored, and no name that could be out of date.
    const closed = new Set(
      (await personalData.reportAccounts(accounts))
        .filter(({ status }) => status === "closed")
        .map(({ accountId }) => accountId),
    );
    for (const { entryId, decision } of entries) {
      if (closed.has(decision.accountId)) {
        await archive.forgetAccount(entryId, decision.accountId);
      }
    }
  };
}

/** One entry for each person, dated by the oldest thing stored about them. */
function listAccounts(entries: readonly ArchivedDecision[]): ReportedAccount[] {
  const oldest = new Map<string, string>();
  for (const { decision } of entries) {
    const { accountId, createdAtIso } = decision;
    const known = oldest.get(accountId);
    if (accountId !== FORGOTTEN_ACCOUNT && (known === undefined || createdAtIso < known)) {
      oldest.set(accountId, createdAtIso);
    }
  }
  return [...oldest].map(([accountId, updatedAt]) => ({ accountId, updatedAt }));
}
