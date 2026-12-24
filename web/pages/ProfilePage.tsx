import { type FormEvent, useState } from 'react';
import type { City, Diet, Profile } from '../../src/contract.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { api } from '../lib/api.js';
import { ALLERGEN_LABELS, CITY_NAMES, DIET_LABELS } from '../lib/labels.js';
import { useAction } from '../lib/useAction.js';

export function ProfilePage({ profile, onSaved }: { profile: Profile; onSaved: (profile: Profile) => void }) {
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  const hasAddress = !profile.address.startsWith('Address not set'); // the server's placeholder for a new account

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const others = text('other_allergens').split(',').map((name) => name.trim()).filter(Boolean);
    setSaved(false);
    void run(async () => {
      onSaved(await api.updateMe({
        name: text('name'),
        address: text('address'),
        city: text('city') as City,
        diet: text('diet') as Diet,
        allergens: [...data.getAll('allergens').map(String), ...others],
        budget: text('budget') ? Number(text('budget')) : null,
      }));
      setSaved(true);
    });
  }

  return (
    <main className="page">
      <h1>Your profile</h1>
      <p>Genie checks these on every dish. In chat you can make them stricter, never looser.</p>
      <form className="profile-form" onSubmit={submit} onChange={() => setSaved(false)}>
        <label>Name<input name="name" defaultValue={profile.name} required maxLength={80} autoComplete="name" /></label>
        <label>Delivery address<input name="address" defaultValue={hasAddress ? profile.address : ''} placeholder="Flat, building, street" required minLength={5} maxLength={300} autoComplete="street-address" /></label>
        <label>
          City
          <select name="city" defaultValue={profile.city}>
            {CITY_NAMES.map((city) => <option key={city}>{city}</option>)}
          </select>
        </label>

        <fieldset>
          <legend>What do you eat?</legend>
          <div className="choices">
            {Object.entries(DIET_LABELS).map(([diet, label]) => (
              <label key={diet} className="choice">
                <input type="radio" name="diet" value={diet} defaultChecked={profile.diet === diet} />{label}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Allergies</legend>
          <div className="choices">
            {Object.entries(ALLERGEN_LABELS).map(([allergen, label]) => (
              <label key={allergen} className="choice">
                <input type="checkbox" name="allergens" value={allergen} defaultChecked={profile.allergens.includes(allergen)} />{label}
              </label>
            ))}
          </div>
          <label>
            Anything else, separated by commas
            <input name="other_allergens" key={profile.unverified_allergens.join()} defaultValue={profile.unverified_allergens.join(', ')} aria-describedby="other-hint" />
          </label>
          <p id="other-hint" className="hint">
            Our menus do not list other allergens, so we cannot prove a dish is safe. While one is listed here, nothing can be added to your cart.
          </p>
        </fieldset>

        <label>
          Budget per order, in rupees
          <input name="budget" type="number" min={1} step={1} inputMode="numeric" defaultValue={profile.budget ?? ''} aria-describedby="budget-hint" />
        </label>
        <p id="budget-hint" className="hint">Optional. We ask you twice before placing an order above it.</p>

        <ErrorNote code={error} />
        <div className="save-row">
          <button type="submit" className="button dark" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
          <p role="status">{saved && <>Profile saved. <a href="#/">Start ordering</a></>}</p>
        </div>
      </form>
    </main>
  );
}
