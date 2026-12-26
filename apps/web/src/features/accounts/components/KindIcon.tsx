import type { AccountKind } from '@remidy/contracts';
import { Banknote, CreditCard, Landmark, PiggyBank, Wallet, type LucideIcon } from 'lucide-react';

const ICONS: Record<AccountKind, LucideIcon> = {
  checking: Landmark,
  savings: PiggyBank,
  credit_card: CreditCard,
  cash: Banknote,
  other: Wallet,
};

/** The account's type as an icon, beside its name, which says the type in words too. */
export function KindIcon({ kind }: { kind: AccountKind | null }) {
  const Icon = ICONS[kind ?? 'other'];
  return (
    <span className="flex size-10 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
      <Icon aria-hidden="true" className="size-5" />
    </span>
  );
}
