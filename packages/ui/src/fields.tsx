/** Text, number and date fields. Each keeps what was typed, and passes on the value it means. */
import {
  type DateOnly,
  formatDate,
  formatFixed,
  formatQuantity,
  formatRate,
  formatRupees,
  type Paise,
  parseFixed,
  parseQuantity,
  parseRate,
  parseRupees,
  parseTypedDate,
  type Quantity,
  type Rate,
  type Result,
} from "@distro/core";
import { type ReactNode, useId, useState } from "react";

export interface FieldProps {
  readonly label: string;
  /** Hides the label on screen but keeps it for screen readers. Used inside tables. */
  readonly bare?: boolean;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly disabled?: boolean | undefined;
}

/** A label, a control, and its hint or error, tied together for screen readers. */
export function FieldFrame(
  props: FieldProps & {
    readonly children: (attributes: {
      id: string;
      "aria-invalid"?: true;
      "aria-describedby"?: string;
    }) => ReactNode;
  },
) {
  const { label, bare = false, error, hint, children } = props;
  const id = useId();
  const note = error ?? hint;
  const attributes = {
    id,
    ...(error === undefined ? {} : { "aria-invalid": true as const }),
    ...(note === undefined ? {} : { "aria-describedby": `${id}-note` }),
  };
  return (
    <div className={bare ? "field bare" : "field"}>
      <label htmlFor={id} className={bare ? "hidden" : undefined}>
        {label}
      </label>
      {children(attributes)}
      {note === undefined ? null : (
        <span id={`${id}-note`} className={error === undefined ? "hint" : "error"}>
          {note}
        </span>
      )}
    </div>
  );
}

export function TextField(
  props: FieldProps & {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly type?: "text" | "password" | "email";
    readonly maxLength?: number;
    readonly autoComplete?: string;
    readonly lines?: number;
  },
) {
  const {
    value,
    onChange,
    type = "text",
    maxLength = 200,
    autoComplete = "off",
    lines,
    disabled,
  } = props;
  const common = { value, maxLength, autoComplete, disabled };
  return (
    <FieldFrame {...props}>
      {(attributes) =>
        lines === undefined ? (
          <input
            {...attributes}
            {...common}
            type={type}
            onChange={(e) => onChange(e.target.value)}
          />
        ) : (
          <textarea
            {...attributes}
            {...common}
            rows={lines}
            onChange={(e) => onChange(e.target.value)}
          />
        )
      }
    </FieldFrame>
  );
}

interface ValueFieldProps<T> extends FieldProps {
  readonly value: T | undefined;
  readonly onChange: (value: T | undefined) => void;
}

interface Kind<T> {
  readonly parse: (text: string) => Result<T, unknown>;
  readonly format: (value: T) => string;
  readonly problem: string;
  readonly className: string;
}

/**
 * A field for one kind of value. While typing, the text is the user's; when they leave, it is
 * written the standard way. Text that means nothing is kept and marked, never silently changed.
 */
function ValueField<T>({ kind, ...props }: ValueFieldProps<T> & { readonly kind: Kind<T> }) {
  const { value, onChange, error, disabled } = props;
  const [typed, setTyped] = useState<string>();
  const [wrong, setWrong] = useState(false);
  const read = (text: string) =>
    text.trim() === "" ? { ok: true as const, value: undefined } : kind.parse(text.trim());
  return (
    <FieldFrame {...props} error={wrong ? kind.problem : error}>
      {(attributes) => (
        <input
          {...attributes}
          type="text"
          inputMode={kind.className === "date" ? "text" : "decimal"}
          className={kind.className}
          value={typed ?? (value === undefined ? "" : kind.format(value))}
          disabled={disabled}
          autoComplete="off"
          maxLength={40}
          onChange={(e) => {
            const text = e.target.value;
            setTyped(text);
            setWrong(false);
            const result = read(text);
            onChange(result.ok ? result.value : undefined);
          }}
          onBlur={() => {
            if (typed === undefined) return;
            const good = read(typed).ok;
            setWrong(!good);
            if (good) setTyped(undefined);
          }}
        />
      )}
    </FieldFrame>
  );
}

const MONEY: Kind<Paise> = {
  parse: parseRupees,
  format: (v) => formatRupees(v, { symbol: false }),
  problem: "Not an amount",
  className: "number",
};
const QUANTITY: Kind<Quantity> = {
  parse: parseQuantity,
  format: (v) => formatQuantity(v),
  problem: "Not a quantity",
  className: "number",
};
const RATE: Kind<Rate> = {
  parse: parseRate,
  format: formatRate,
  problem: "Not a rate",
  className: "number",
};
const PERCENT: Kind<number> = {
  parse: (text) => parseFixed(text.replace(/%$/, ""), 2),
  format: (v) => formatFixed(v, 2),
  problem: "Not a percentage",
  className: "number short",
};
const WHOLE: Kind<number> = {
  parse: (text) => parseFixed(text, 0),
  format: String,
  problem: "Not a whole number",
  className: "number short",
};

/** An amount in rupees, shown with Indian grouping. */
export const MoneyField = (props: ValueFieldProps<Paise>) => <ValueField {...props} kind={MONEY} />;
export const QuantityField = (props: ValueFieldProps<Quantity>) => (
  <ValueField {...props} kind={QUANTITY} />
);
export const RateField = (props: ValueFieldProps<Rate>) => <ValueField {...props} kind={RATE} />;
/** A percentage, held in hundredths of a percent. */
export const PercentField = (props: ValueFieldProps<number>) => (
  <ValueField {...props} kind={PERCENT} />
);
/** A whole number, such as days. */
export const WholeField = (props: ValueFieldProps<number>) => (
  <ValueField {...props} kind={WHOLE} />
);

/** A date typed as 11, 11-12 or 11/12/26, filling in the rest from `today`. */
export function DateField({
  today,
  ...props
}: ValueFieldProps<DateOnly> & { readonly today: DateOnly }) {
  const kind: Kind<DateOnly> = {
    parse: (text) => parseTypedDate(text, today),
    format: formatDate,
    problem: "Not a date",
    className: "date",
  };
  return <ValueField {...props} kind={kind} />;
}

export function SelectField<T extends string>(
  props: FieldProps & {
    readonly value: T;
    readonly onChange: (value: T) => void;
    readonly options: readonly { readonly value: T; readonly label: string }[];
  },
) {
  const { value, onChange, options, disabled } = props;
  return (
    <FieldFrame {...props}>
      {(attributes) => (
        <select
          {...attributes}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value as T)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </FieldFrame>
  );
}

export function CheckField(
  props: FieldProps & { readonly value: boolean; readonly onChange: (value: boolean) => void },
) {
  const { value, onChange, disabled } = props;
  return (
    <FieldFrame {...props}>
      {(attributes) => (
        <input
          {...attributes}
          type="checkbox"
          checked={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
      )}
    </FieldFrame>
  );
}
