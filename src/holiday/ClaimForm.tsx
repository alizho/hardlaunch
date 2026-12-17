import { useState, type FormEvent } from "react";
import { SIZES, submitClaim, type Size } from "./submit";

type Status = "idle" | "sending" | "sent" | "error";

/** A light check: something, an @, something, a dot, something. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ClaimForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [size, setSize] = useState<Size | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [missing, setMissing] = useState<string[]>([]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const empty = [
      !name.trim() && "name",
      !EMAIL.test(email.trim()) && "email",
      phone.replace(/\D/g, "").length < 6 && "phone number",
      !address.trim() && "address",
      !size && "size",
    ].filter(Boolean) as string[];
    setMissing(empty);
    if (empty.length || !size) return;

    setStatus("sending");
    try {
      await submitClaim({ name: name.trim(), email: email.trim(), phone: phone.trim(), address: address.trim(), size });
      setStatus("sent");
    } catch {
      setStatus("error");
    }
  };

  if (status === "sent") {
    return (
      <div className="claim-card dotted claim-done" role="status">
        <img className="claim-done-icon" src="/holiday/icons/heart.svg" alt="" width={96} height={96} />
        <h2 className="claim-done-title">You’re on the list</h2>
        <p className="claim-done-text">
          Thanks, {name.trim().split(/\s+/)[0]}. Your merch in size {size} ships soon.
        </p>
      </div>
    );
  }

  const invalid = (field: string) => missing.includes(field);
  const clear = (field: string) => setMissing((fields) => fields.filter((f) => f !== field));

  return (
    <form className="claim-card dotted" onSubmit={onSubmit} noValidate>
      <div className="claim-field">
        <label className="claim-label" htmlFor="claim-name">
          Name
        </label>
        <input
          id="claim-name"
          className="claim-input"
          name="name"
          autoComplete="name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clear("name");
          }}
          aria-invalid={invalid("name")}
          placeholder="Your full name"
        />
      </div>

      <div className="claim-row">
        <div className="claim-field">
          <label className="claim-label" htmlFor="claim-email">
            Email
          </label>
          <input
            id="claim-email"
            className="claim-input"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              clear("email");
            }}
            aria-invalid={invalid("email")}
            placeholder="you@company.com"
          />
        </div>

        <div className="claim-field">
          <label className="claim-label" htmlFor="claim-phone">
            Phone
          </label>
          <input
            id="claim-phone"
            className="claim-input"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              clear("phone number");
            }}
            aria-invalid={invalid("phone number")}
            placeholder="+1 555 123 4567"
          />
        </div>
      </div>

      <div className="claim-field">
        <label className="claim-label" htmlFor="claim-address">
          Address
        </label>
        <textarea
          id="claim-address"
          className="claim-input claim-textarea"
          name="address"
          autoComplete="street-address"
          rows={3}
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            clear("address");
          }}
          aria-invalid={invalid("address")}
          placeholder={"Street and number\nPostal code, city\nCountry"}
        />
      </div>

      <fieldset className="claim-field claim-sizes" aria-invalid={invalid("size")}>
        <legend className="claim-label">Size</legend>
        <div className="size-row">
          {SIZES.map((option) => (
            <label key={option} className="size-pill" data-cursor="point">
              <input
                type="radio"
                name="size"
                value={option}
                checked={size === option}
                onChange={() => {
                  setSize(option);
                  clear("size");
                }}
              />
              <span>{option}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {missing.length > 0 && (
        <p className="claim-error" role="alert">
          Add your {missing.join(" and ").replace(/ and (?=.* and )/, ", ")} so we can ship it.
        </p>
      )}
      {status === "error" && (
        <p className="claim-error" role="alert">
          That didn’t go through. Try again in a moment.
        </p>
      )}

      <button className="hl-button claim-submit" type="submit" disabled={status === "sending"}>
        {status === "sending" ? "Sending…" : "Full send"}
      </button>
    </form>
  );
}
