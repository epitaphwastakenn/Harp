import { BoxSelectIcon, PlusIcon, XIcon } from "lucide-react";
import { ContextChip, ContextChipAction, ContextChipLabel } from "../ContextChip";

export function ComposerStudioSelectionChip(props: {
  readonly label: string;
  readonly attached: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <div className="flex min-w-0 px-1 pb-1 text-sm" data-composer-studio-selection>
      <ContextChip kind="environment" {...(props.attached ? {} : { state: "unresolved" as const })}>
        <BoxSelectIcon aria-hidden />
        <ContextChipLabel>{props.label}</ContextChipLabel>
        <ContextChipAction
          aria-label={
            props.attached
              ? "Do not send the Studio selection with this message"
              : "Send the Studio selection with this message"
          }
          onClick={props.onToggle}
        >
          {props.attached ? <XIcon aria-hidden /> : <PlusIcon aria-hidden />}
        </ContextChipAction>
      </ContextChip>
    </div>
  );
}
