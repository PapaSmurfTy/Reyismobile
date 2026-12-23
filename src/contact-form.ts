/** Puts a message on the form field itself and takes the customer there. */
export function showFieldError(input: HTMLElement, message: string) {
  const note = document.createElement("span");
  note.className = "field-err";
  note.id = `${input.getAttribute("name")}-error`;
  note.textContent = message;
  (input.closest("label.tick") ?? input).after(note);
  input.setAttribute("aria-invalid", "true");
  input.setAttribute("aria-describedby", note.id);
  input.focus({ preventScroll: true });
  input.closest("label")!.scrollIntoView({ block: "center" });
  input.addEventListener("input", () => clearFieldError(input), { once: true });
}

export function clearFieldError(input: HTMLElement) {
  if (!input.hasAttribute("aria-invalid")) return;
  document.getElementById(input.getAttribute("aria-describedby") ?? "")?.remove();
  input.removeAttribute("aria-invalid");
  input.removeAttribute("aria-describedby");
}

/** The fields the booking and VIP pages share. */
export const contactFields = (cities: string[]) => `
  <label class="f">Name<input name="name" autocomplete="name"></label>
  <label class="f">Cell phone<input name="phone" type="tel" autocomplete="tel" inputmode="tel"></label>
  <label class="f">Street address<input name="address" autocomplete="street-address"></label>
  <label class="f">City<select name="city">${cities.map((c) => `<option>${c}</option>`).join("")}</select></label>
  <label class="f wide">Car (year, make and model)<input name="vehicle" placeholder="2021 Toyota Camry"></label>`;
