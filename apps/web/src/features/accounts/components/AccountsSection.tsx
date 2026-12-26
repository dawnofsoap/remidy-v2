import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { usePersonalSpace } from '../../../core/space.tsx';
import { Button, EmptyState, ErrorState, List, ListRow, LoadingState } from '../../../ui/index.ts';
import { ACCOUNTS_KEY, KIND_LABELS, maskedLastFour, useAccounts, type Account } from '../api.ts';
import { AccountModal } from './AccountModal.tsx';
import { KindIcon } from './KindIcon.tsx';

/** What the modal is showing: a new account, one being edited, or nothing. */
type Editing = { account: Account | null } | null;

/** The person's own accounts that pay bills, such as a checking account or a card. */
export function AccountsSection() {
  const personal = usePersonalSpace();
  const queryClient = useQueryClient();
  const accounts = useAccounts();
  const [editing, setEditing] = useState<Editing>(null);
  const [showArchived, setShowArchived] = useState(false);

  if (accounts.isPending || !personal) return <LoadingState label="Loading accounts" />;
  if (accounts.isError) {
    return <ErrorState message="Accounts couldn’t load." onRetry={() => void accounts.refetch()} />;
  }

  const own = accounts.data.filter((account) => account.spaceId === personal.id);
  const active = own.filter((account) => !account.archived);
  const archived = own.filter((account) => account.archived);
  const open = (account: Account) => () => {
    setEditing({ account });
  };
  const add = (
    <Button
      variant="secondary"
      onClick={() => {
        setEditing({ account: null });
      }}
    >
      Add account
    </Button>
  );

  return (
    <div className="flex flex-col gap-3">
      {active.length === 0 ? (
        <EmptyState
          title="No accounts"
          description="Add the accounts you pay bills from, so each payment can say which one it came from."
          action={add}
        />
      ) : (
        <>
          <List label="Accounts" columns>
            {active.map((account) => (
              <AccountRow key={account.id} account={account} onClick={open(account)} />
            ))}
          </List>
          <div>{add}</div>
        </>
      )}

      {archived.length > 0 ? (
        <div className="flex flex-col gap-3">
          <div>
            <Button
              variant="ghost"
              aria-expanded={showArchived}
              onClick={() => {
                setShowArchived((shown) => !shown);
              }}
            >
              {showArchived ? 'Hide archived' : `Show archived (${String(archived.length)})`}
            </Button>
          </div>
          {showArchived ? (
            <List label="Archived accounts" columns>
              {archived.map((account) => (
                <AccountRow key={account.id} account={account} onClick={open(account)} />
              ))}
            </List>
          ) : null}
        </div>
      ) : null}

      {editing ? (
        <AccountModal
          spaceId={personal.id}
          account={editing.account}
          onClose={() => {
            setEditing(null);
          }}
          onChanged={() => queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY })}
        />
      ) : null}
    </div>
  );
}

function AccountRow({ account, onClick }: { account: Account; onClick: () => void }) {
  const subtitle = [
    account.kind ? KIND_LABELS[account.kind] : null,
    account.institution,
    account.lastFour ? maskedLastFour(account.lastFour) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <ListRow
      title={account.name}
      subtitle={subtitle}
      start={<KindIcon kind={account.kind} />}
      onClick={onClick}
    />
  );
}
