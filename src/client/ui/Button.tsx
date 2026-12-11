import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

type Variant = "default" | "primary" | "danger" | "danger-solid" | "quiet";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  small?: boolean;
  loading?: boolean;
  icon?: IconName;
  children?: ReactNode;
  /** Makes an icon-only button; the label becomes its accessible name. */
  iconOnly?: string;
}

const VARIANT_CLASS: Record<Variant, string> = {
  default: "",
  primary: "btn-primary",
  danger: "btn-danger",
  "danger-solid": "btn-danger-solid",
  quiet: "btn-quiet",
};

export function Button(props: ButtonProps) {
  const {
    variant = "default",
    small,
    loading,
    icon,
    children,
    iconOnly,
    onClick,
    className,
    ...rest
  } = props;
  const classes = [
    "btn",
    VARIANT_CLASS[variant],
    small ? "btn-sm" : "",
    iconOnly ? "btn-icon" : "",
    className ?? "",
  ];
  return (
    <button
      type="button"
      {...rest}
      className={classes.filter(Boolean).join(" ")}
      aria-busy={loading || undefined}
      aria-label={iconOnly}
      title={iconOnly ?? rest.title}
      onClick={loading ? undefined : onClick}
    >
      {loading ? <span className="spinner" aria-hidden="true" /> : icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
