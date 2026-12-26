import { SelectField } from '../../../ui/index.ts';
import { accountLabel, useAccounts } from '../api.ts';

interface AccountFieldProps {
  label: string;
  /** The space whose accounts can be chosen: the owner's personal space. */
  spaceId: string;
  /** The account chosen, or '' for none. */
  value: string;
  onChange: (accountId: string) => void;
  hint?: string;
  error?: string;
}

/**
 * A choice of the owner's accounts that aren't archived, and None. The one already chosen stays
 * listed even once archived, so editing doesn't quietly change it. Shows nothing without accounts.
 */
export function AccountField({ label, spaceId, value, onChange, hint, error }: AccountFieldProps) {
  const accounts = useAccounts();
  const choices = (accounts.data ?? []).filter(
    (account) => account.spaceId === spaceId && (!account.archived || account.id === value),
  );
  if (choices.length === 0) return null;
  return (
    <SelectField
      label={label}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      {...(hint ? { hint } : {})}
      {...(error ? { error } : {})}
    >
      <option value="">None</option>
      {choices.map((account) => (
        <option key={account.id} value={account.id}>
          {accountLabel(account)}
        </option>
      ))}
    </SelectField>
  );
}
