import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { CellValue } from "./Cell";
import { newField } from "./model";

it("keeps unset checkbox cells visible as unchecked controls", () => {
  const field = newField("checkbox");
  const { rerender } = render(<CellValue field={field} value={null} />);
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(screen.getByRole("checkbox")).toHaveAttribute("aria-disabled", "true");
  rerender(<CellValue field={field} value={null} interactive />);
  expect(screen.getByRole("checkbox")).not.toHaveAttribute("aria-disabled", "true");
});

it("groups multiple people and keeps full names in details without changing single-person chips", () => {
  const options = Array.from({ length: 6 }, (_, index) => ({
    id: String(index), label: "成员" + (index + 1), color: "blue",
  }));
  const field = { ...newField("person"), options };
  const ids = options.map(o => o.id);
  const { container, rerender } = render(<CellValue field={field} value={ids} />);
  const names = options.map(person => person.label).join("、");
  const group = screen.getByRole("img", { name: names });
  expect(group).toHaveAttribute("data-slot", "avatar-group");
  expect(group).toHaveAttribute("title", names);
  expect(group.querySelectorAll('[data-slot="avatar"]')).toHaveLength(3);
  expect(group.querySelector('[data-slot="avatar-group-count"]')).toHaveTextContent("+3");
  expect(group.querySelector(".sheet-person-name")).toBeNull();

  rerender(<CellValue field={field} value={ids.slice(0, 2)} />);
  expect(container.querySelectorAll('[data-slot="avatar"]')).toHaveLength(2);
  expect(container.querySelector('[data-slot="avatar-group-count"]')).toBeNull();
  rerender(<CellValue field={field} value={ids.slice(0, 1)} />);
  expect(screen.getByText("成员1")).toBeVisible();
  expect(container.querySelector('[data-slot="avatar-group"]')).toBeNull();
  rerender(<CellValue field={field} value={ids} expanded />);
  expect(container.querySelectorAll(".sheet-person-name")).toHaveLength(6);
  rerender(<CellValue field={field} value={[]} />);
  expect(container).toBeEmptyDOMElement();
});
