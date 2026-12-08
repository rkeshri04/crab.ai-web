import { useId, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type PasswordFieldProps = Omit<ComponentProps<"input">, "id" | "type" | "onChange"> & {
  label: string;
  onChange: (value: string) => void;
};

export function PasswordField({ label, onChange, ...props }: PasswordFieldProps) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="password" required onChange={(event) => onChange(event.target.value)} {...props} />
    </div>
  );
}

export interface NewPassword {
  password: string;
  repeat: string;
}

interface NewPasswordFieldsProps {
  /** Whose password it is, if known, so that password managers save it under the right account. */
  email?: string;
  value: NewPassword;
  onChange: (value: NewPassword) => void;
  /** Id of the error that describes the fields, while there is one. */
  errorId?: string;
}

/** The new password and its repeat. */
export function NewPasswordFields({ email, value, onChange, errorId }: NewPasswordFieldsProps) {
  return (
    <>
      {email && <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />}
      <PasswordField
        label="New password"
        autoComplete="new-password"
        aria-describedby={errorId}
        value={value.password}
        onChange={(password) => onChange({ ...value, password })}
      />
      <PasswordField
        label="Repeat new password"
        autoComplete="new-password"
        aria-describedby={errorId}
        value={value.repeat}
        onChange={(repeat) => onChange({ ...value, repeat })}
      />
    </>
  );
}
