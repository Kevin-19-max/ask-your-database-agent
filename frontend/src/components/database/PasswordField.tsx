import { forwardRef, useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Field } from "../ui/Field";

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  readonly label: string;
  readonly hint?: string;
  readonly error?: string;
}

/** Masked password input with an accessible show/hide toggle. */
export const PasswordField = forwardRef<HTMLInputElement, Props>(function PasswordField(props, ref) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      ref={ref}
      type={shown ? "text" : "password"}
      autoComplete="new-password"
      spellCheck={false}
      autoCapitalize="off"
      mono
      adornment={
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-pressed={shown}
          aria-label={shown ? "Hide password" : "Show password"}
          className="inline-flex size-9 items-center justify-center rounded-ctl text-ink-2 hover:bg-well hover:text-ink"
        >
          {shown ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
        </button>
      }
      {...props}
    />
  );
});
