import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useFocusReturn } from "./useFocusReturn";

function Panel({
  isEngaged,
  hasButton = true,
}: {
  readonly isEngaged: boolean;
  readonly hasButton?: boolean;
}) {
  const ref = useFocusReturn<HTMLDivElement>(isEngaged);
  return (
    <>
      <div ref={ref} tabIndex={-1} data-testid="panel">
        {hasButton && <button type="button">Undo</button>}
      </div>
      <button type="button">Elsewhere</button>
    </>
  );
}

describe("useFocusReturn", () => {
  it("puts lost focus on the first control when the work ends", () => {
    const { rerender } = render(<Panel isEngaged />);
    expect(document.body).toHaveFocus();

    rerender(<Panel isEngaged={false} />);

    expect(screen.getByRole("button", { name: "Undo" })).toHaveFocus();
  });

  it("takes the element itself when it has no control left", () => {
    const { rerender } = render(<Panel isEngaged hasButton={false} />);

    rerender(<Panel isEngaged={false} hasButton={false} />);

    expect(screen.getByTestId("panel")).toHaveFocus();
  });

  it("leaves focus that a person has moved elsewhere", () => {
    const { rerender } = render(<Panel isEngaged />);
    screen.getByRole("button", { name: "Elsewhere" }).focus();

    rerender(<Panel isEngaged={false} />);

    expect(screen.getByRole("button", { name: "Elsewhere" })).toHaveFocus();
  });

  it("does nothing when a page opens", () => {
    render(<Panel isEngaged={false} />);

    expect(document.body).toHaveFocus();
  });
});
