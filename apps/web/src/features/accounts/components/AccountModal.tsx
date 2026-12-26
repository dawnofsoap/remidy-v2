import { ACCOUNT_NAME_MAX, INSTITUTION_MAX, type AccountKind } from '@remidy/contracts';
import { useState, type SyntheticEvent } from 'react';
import { RequestFailure } from '../../../core/session.ts';
import { Button, Modal, ModalActions, SelectField, TextField, toast } from '../../../ui/index.ts';
import {
  createAccount,
  deleteAccount,
  KIND_LABELS,
  suggestedName,
  updateAccount,
  type Account,
} from '../api.ts';

interface AccountModalProps {
  spaceId: string;
  /** The account to edit, or null to add one. */
  account: Account | null;
  onClose: () => void;
  /** Called after any change is saved, so the list can refresh. */
  onChanged: () => Promise<void>;
}

type Field = 'name' | 'kind' | 'institution' | 'lastFour';

const messageOf = (failure: unknown) =>
  failure instanceof RequestFailure ? failure.message : 'That didn’t work. Try again.';

/** Adds an account, or edits, archives, restores or deletes one. */
export function AccountModal({ spaceId, account, onClose, onChanged }: AccountModalProps) {
  const [name, setName] = useState(account?.name ?? '');
  const [kind, setKind] = useState<AccountKind | ''>(account?.kind ?? '');
  const [institution, setInstitution] = useState(account?.institution ?? '');
  const [lastFour, setLastFour] = useState(account?.lastFour ?? '');
  const [busy, setBusy] = useState<'save' | 'archive' | 'delete' | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // A new account's name is made from its details until the person types their own.
  const [nameTyped, setNameTyped] = useState(account !== null);

  /** Changes a detail, and the name made from them while the person hasn't named it. */
  function changeDetail(field: 'kind' | 'institution' | 'lastFour', value: string) {
    const next = { kind, institution, lastFour, [field]: value } as Parameters<
      typeof suggestedName
    >[0];
    setKind(next.kind);
    setInstitution(next.institution);
    setLastFour(next.lastFour);
    clear(field);
    if (!nameTyped) {
      setName(suggestedName(next));
      clear('name');
    }
  }

  const errorOf = (field: Field) => (fieldErrors[field] ? { error: fieldErrors[field] } : {});
  const clear = (field: Field) => {
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  async function run(action: 'save' | 'archive' | 'delete', change: () => Promise<string>) {
    setBusy(action);
    setError(null);
    setFieldErrors({});
    try {
      const done = await change();
      await onChanged();
      toast(done);
      onClose();
    } catch (failure) {
      const fields = failure instanceof RequestFailure ? failure.fields : {};
      if (Object.keys(fields).length > 0) setFieldErrors(fields);
      else setError(messageOf(failure));
      setConfirmingDelete(false);
    } finally {
      setBusy(null);
    }
  }

  function save(event: SyntheticEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    const problems: Partial<Record<Field, string>> = {};
    if (!kind) problems.kind = 'Choose a type.';
    if (!trimmed) problems.name = 'Enter a name.';
    if (!/^(\d{4})?$/.test(lastFour.trim())) problems.lastFour = 'Enter only the last four digits.';
    if (Object.keys(problems).length > 0 || !kind) {
      setFieldErrors(problems);
      return;
    }
    const fields = {
      name: trimmed,
      kind,
      institution: institution.trim() || null,
      lastFour: lastFour.trim() || null,
    };
    void run('save', async () => {
      if (!account) {
        await createAccount(spaceId, fields);
        return `Added ${trimmed}.`;
      }
      await updateAccount(spaceId, account.id, fields);
      return 'Account saved.';
    });
  }

  const archive = (archived: boolean) =>
    run('archive', async () => {
      if (!account) return '';
      await updateAccount(spaceId, account.id, { archived });
      return archived ? `Archived ${account.name}.` : `Restored ${account.name}.`;
    });

  const remove = () =>
    run('delete', async () => {
      if (!account) return '';
      await deleteAccount(spaceId, account.id);
      return `Deleted ${account.name}.`;
    });

  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={account ? 'Edit account' : 'Add account'}
      description={
        account ? 'Change, archive or delete this account.' : 'Add an account you pay bills from.'
      }
      hideDescription
    >
      <form onSubmit={save} className="flex flex-col gap-4" noValidate>
        <SelectField
          label="Type"
          value={kind}
          onChange={(event) => {
            changeDetail('kind', event.target.value);
          }}
          {...errorOf('kind')}
        >
          <option value="" disabled>
            Choose a type
          </option>
          {Object.entries(KIND_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Bank or card issuer (optional)"
          value={institution}
          maxLength={INSTITUTION_MAX}
          autoComplete="off"
          onChange={(event) => {
            changeDetail('institution', event.target.value);
          }}
          {...errorOf('institution')}
        />
        <TextField
          label="Last four digits (optional)"
          hint="Only the last four are kept, never the full number."
          value={lastFour}
          inputMode="numeric"
          maxLength={4}
          autoComplete="off"
          onChange={(event) => {
            changeDetail('lastFour', event.target.value);
          }}
          {...errorOf('lastFour')}
        />
        <TextField
          label="Name"
          hint="Made from the details above until you change it."
          value={name}
          maxLength={ACCOUNT_NAME_MAX}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
            setNameTyped(true);
            clear('name');
          }}
          {...errorOf('name')}
        />
        {account && !account.archived && !confirmingDelete ? (
          <p className="text-sm text-ink-2">
            Archiving hides it from new bills and payments but keeps it for history.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-danger">
            {error}
          </p>
        ) : null}
        {account && confirmingDelete ? (
          <div
            role="group"
            aria-label="Confirm delete"
            className="flex flex-col gap-3 border-t border-line pt-4"
          >
            <p>
              Delete <strong>{account.name}</strong>? This can’t be undone.
            </p>
            <ModalActions>
              <Button
                variant="secondary"
                onClick={() => {
                  setConfirmingDelete(false);
                }}
              >
                Keep it
              </Button>
              <Button
                variant="danger"
                busy={busy === 'delete'}
                disabled={busy !== null}
                onClick={() => void remove()}
              >
                Delete
              </Button>
            </ModalActions>
          </div>
        ) : (
          <ModalActions
            start={
              account ? (
                <>
                  <Button
                    variant="secondary"
                    busy={busy === 'archive'}
                    disabled={busy !== null}
                    onClick={() => void archive(!account.archived)}
                  >
                    {account.archived ? 'Restore' : 'Archive'}
                  </Button>
                  <Button
                    variant="danger"
                    disabled={busy !== null}
                    onClick={() => {
                      setConfirmingDelete(true);
                    }}
                  >
                    Delete…
                  </Button>
                </>
              ) : null
            }
          >
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" busy={busy === 'save'} disabled={busy !== null}>
              {account ? 'Save' : 'Add'}
            </Button>
          </ModalActions>
        )}
      </form>
    </Modal>
  );
}
