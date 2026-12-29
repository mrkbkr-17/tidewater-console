import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn, wrapsWhenLong } from "@/lib/utils";

// docs/console-look.md: 34 px high (44 px on touch), 9 px radius, panel fill and hairline border;
// primary is solid accent with a subtle top highlight, a shade stronger under the pointer; hover tints the border toward the accent.
// Switched off: grey, with words that can be read (index.css, one rule for every control).
export const buttonVariants = cva(
  "no-print touch-44 inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control text-[13px] font-medium " +
    "transition-colors disabled:pointer-events-none disabled:shadow-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border border-line bg-panel text-fg hover:border-accent/50",
        primary:
          "bg-accent text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/.22)] hover:bg-[color-mix(in_srgb,rgb(var(--accent-solid))_90%,rgb(var(--fg)))]",
        danger: "border border-crit/40 bg-panel text-crit hover:bg-panel-2",
        ghost: "text-muted hover:bg-panel-2 hover:text-fg",
        // The setup's look: every button has a ground. "pressed": one that was used already, and still works.
        soft: "border border-accent/35 bg-accent-soft text-accent hover:border-accent",
        pressed: "border border-line bg-panel-2 text-muted hover:border-accent/50",
      },
      size: { default: "h-[34px] px-3.5", sm: "h-[28px] px-2.5 text-xs", icon: "h-[34px] w-[34px] [@media(pointer:coarse)]:min-w-[44px]" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

/** Around the setup's pages and their pop-up cards: a button that is not the main one takes the soft fill, and all are a little larger. */
export const ButtonLook = React.createContext(false);
const SETUP_SIZE = "h-auto min-h-[38px] px-[15px] py-2 text-[14px]";

/** A button's own properties, its look and size. `asChild`: the look goes on the one child (a link), which stays what it is. */
export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

/** The one button of the console. In the setup pages it takes their look by itself (ButtonLook). */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button", setup = React.useContext(ButtonLook);
    if (setup && (!variant || variant === "default" || variant === "ghost") && size !== "icon") variant = "soft";
    // A tool names its own buttons: a very long name wraps inside the button instead of running off the page.
    const long = wrapsWhenLong(...React.Children.toArray(props.children));
    return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), setup && (!size || size === "default") && SETUP_SIZE, long && [long, "min-h-[28px] py-1.5 text-start"], className)} {...props} />;
  },
);
Button.displayName = "Button";
