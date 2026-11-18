import { useEffect, useRef, useState } from "react";
import type { GroceryListEntry, GroceryTrip } from "@/api/types";
import {
  useCompleteTrip,
  useCreateGroceryEntry,
  useCreatePlaceholderGroceryEntry,
  useCreateTrip,
  useDeleteGroceryEntry,
  useDeleteTrip,
  useGroceryEntries,
  useGroceryStores,
  useItemSearch,
  useTrips,
  useUpdateGroceryEntry,
  useUpdateTrip,
} from "@/api/hooks";
import { toIsoDate } from "@/lib/dates";
import { useEscapeToClose } from "@/lib/useEscapeToClose";
import { usdaFoodToPrefill, type ItemFormPrefill } from "@/lib/itemPrefill";
import { ItemEditDialog } from "@/components/ItemEditDialog";
import { UsdaSearchPanel } from "@/components/UsdaSearchPanel";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { CheckIcon, PencilIcon, PlusIcon } from "@/components/icons";

const ANY_STORE = "__any__";

function isCompatible(entry: GroceryListEntry, tripStoreId: number | null): boolean {
  // A trip with no store accepts anything. A trip WITH a store only
  // accepts items that are store-agnostic (no stores at all) or that
  // explicitly carry that store - matches the backend's own
  // _check_trip_compatibility exactly, checked here too so a drop
  // that's going to fail never even LOOKS like it worked, rather than
  // relying on the backend's rejection alone.
  if (tripStoreId == null) return true;
  if (entry.grocery_stores.length === 0) return true;
  return entry.grocery_stores.some((s) => s.id === tripStoreId);
}

/** Inline search shown when resolving a placeholder into a real item
 * (see design discussion: the hot dog buns example - "I'd still like
 * to add it to the grocery list and then replace it with the actual
 * information of the product I did get"). Same search-then-select
 * shape as AddItemDialog, just embedded directly in the card instead
 * of a separate dialog. */
function ResolvePlaceholderSearch({ entryId, onDone }: { entryId: number; onDone: () => void }) {
  const [query, setQuery] = useState("");
  const itemsQuery = useItemSearch(query);
  const updateEntry = useUpdateGroceryEntry();
  // USDA fallback (see design discussion), same shape as the add-to-meal
  // and recipe-ingredient searches - nothing matched among your own
  // items, so offer to look it up and create a real item from it. A
  // picked result resolves the placeholder immediately once created,
  // rather than just selecting it for a further step - resolving IS
  // the whole action here.
  const [showUsda, setShowUsda] = useState(false);
  const [usdaPrefill, setUsdaPrefill] = useState<ItemFormPrefill | null>(null);

  const hasQuery = query.trim().length > 0;
  const results = (itemsQuery.data ?? []).slice(0, 5);

  return (
    <div className="mt-1 border-t border-gray-200 dark:border-gray-600 pt-1">
      {showUsda ? (
        <UsdaSearchPanel
          initialQuery={query.trim()}
          onPick={(food) => setUsdaPrefill(usdaFoodToPrefill(food))}
          onBack={() => setShowUsda(false)}
        />
      ) : (
        <>
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search for the real item..."
            className="w-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded px-2 py-1 text-xs mb-1"
          />
          {hasQuery &&
            results.map((item) => (
              <button
                key={item.item_id}
                onClick={() => updateEntry.mutate({ entryId, itemId: item.item_id }, { onSuccess: onDone })}
                className="w-full text-left text-xs py-1 px-1 hover:bg-gray-100 dark:hover:bg-gray-600 rounded truncate"
              >
                {item.brand ? `${item.name} (${item.brand})` : item.name}
              </button>
            ))}
          {hasQuery && !itemsQuery.isFetching && results.length === 0 && (
            <div className="text-center py-2">
              <div className="text-xs text-gray-400 dark:text-gray-400 mb-1">No matches</div>
              <button
                onClick={() => setShowUsda(true)}
                className="px-2 py-1 rounded bg-blue-500 text-white text-xs hover:bg-blue-600"
              >
                Search USDA for "{query.trim()}"
              </button>
            </div>
          )}
          {hasQuery && results.length > 0 && (
            <button
              onClick={() => setShowUsda(true)}
              className="w-full text-center text-xs text-blue-600 dark:text-blue-400 hover:underline py-1"
            >
              Not finding it? Search USDA
            </button>
          )}
          <button onClick={onDone} className="text-xs text-gray-400 dark:text-gray-400 hover:text-gray-600 mt-1">
            Cancel
          </button>
        </>
      )}

      {usdaPrefill && (
        <ItemEditDialog
          itemId={null}
          stacked
          prefill={usdaPrefill}
          onClose={() => setUsdaPrefill(null)}
          onCreated={(created) => {
            setUsdaPrefill(null);
            updateEntry.mutate({ entryId, itemId: created.item_id }, { onSuccess: onDone });
          }}
        />
      )}
    </div>
  );
}

/** Adds to the pool - searches existing items first (same as every
 * other add-item entry point in the app), with a placeholder as the
 * explicit fallback rather than the only option. The input is a fixed
 * element at the top of its panel; matches float below it as a dropdown
 * over the list, so the input never moves however many results appear. */
function AddToPoolSearch() {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const itemsQuery = useItemSearch(query);
  const createEntry = useCreateGroceryEntry();
  const createPlaceholder = useCreatePlaceholderGroceryEntry();

  const trimmed = query.trim();
  const hasQuery = trimmed.length > 0;
  const results = (itemsQuery.data ?? []).slice(0, 6);
  const showDropdown = open && hasQuery;

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(false);
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function handleAddItem(itemId: number) {
    createEntry.mutate(itemId, { onSuccess: () => setQuery("") });
  }

  function handleAddPlaceholder() {
    if (!trimmed) return;
    createPlaceholder.mutate(trimmed, { onSuccess: () => setQuery("") });
  }

  const errorMessage = createEntry.isError
    ? (createEntry.error as Error).message
    : createPlaceholder.isError
      ? (createPlaceholder.error as Error).message
      : null;

  return (
    <div ref={wrapperRef} className="relative mb-3 shrink-0">
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Search your items to add..."
        className="w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 rounded-lg px-3 py-2 text-sm"
      />
      {showDropdown && (
        <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg shadow-xl max-h-80 overflow-y-auto">
          {results.map((item) => (
            <button
              key={item.item_id}
              onClick={() => handleAddItem(item.item_id)}
              disabled={createEntry.isPending}
              className="w-full text-left px-3 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-600 border-b border-gray-100 dark:border-gray-600 disabled:opacity-40"
            >
              {item.brand ? `${item.name} (${item.brand})` : item.name}
            </button>
          ))}
          {!itemsQuery.isFetching && results.length === 0 && (
            <div className="px-3 py-2 text-xs text-gray-400 dark:text-gray-300">No matches</div>
          )}
          <button
            onClick={handleAddPlaceholder}
            disabled={createPlaceholder.isPending}
            className="w-full text-left px-3 py-2 text-sm text-blue-600 dark:text-blue-400 hover:bg-gray-50 dark:hover:bg-gray-600 disabled:opacity-40"
          >
            Add "{trimmed}" as a placeholder
          </button>
          {errorMessage && <div className="px-3 py-2 text-xs text-red-500">{errorMessage}</div>}
        </div>
      )}
    </div>
  );
}

function EntryCard({ entry, tinted = false, deleteLabel = "Remove from list", onDragStart, onDelete }: {
  entry: GroceryListEntry;
  tinted?: boolean;
  deleteLabel?: string;
  onDragStart: (e: React.DragEvent, entry: GroceryListEntry) => void;
  onDelete: (entry: GroceryListEntry) => void;
}) {
  const updateEntry = useUpdateGroceryEntry();
  const [quantityInput, setQuantityInput] = useState(entry.quantity ?? "");
  const [resolving, setResolving] = useState(false);

  function handleQuantityBlur() {
    const trimmed = quantityInput.trim();
    if (trimmed === (entry.quantity ?? "")) return;
    updateEntry.mutate({ entryId: entry.id, quantity: trimmed || null });
  }

  return (
    <div
      draggable
      onDragStart={(e) => onDragStart(e, entry)}
      className={`${
        tinted ? "bg-white dark:bg-gray-700" : "bg-gray-50 dark:bg-gray-700"
      } rounded-lg px-2 py-1.5 mb-1 cursor-grab active:cursor-grabbing`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-gray-800 dark:text-gray-100 truncate">{entry.item_name}</span>
        <button onClick={() => onDelete(entry)} aria-label={deleteLabel} title={deleteLabel} className="text-gray-400 dark:text-gray-400 hover:text-red-500 text-sm shrink-0 px-1">
          &times;
        </button>
      </div>
      {entry.is_placeholder && !resolving && (
        <button
          onClick={() => setResolving(true)}
          className="text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded px-1.5 py-0.5 mt-1 inline-block"
        >
          Still needs info - tap to find the real item
        </button>
      )}
      {resolving && <ResolvePlaceholderSearch entryId={entry.id} onDone={() => setResolving(false)} />}
      <input
        value={quantityInput}
        onChange={(e) => setQuantityInput(e.target.value)}
        onBlur={handleQuantityBlur}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        placeholder="Quantity (optional)"
        className="w-full mt-1 bg-transparent border-none text-xs text-gray-500 dark:text-gray-300 placeholder:text-gray-300 dark:placeholder:text-gray-500 focus:outline-none"
      />
    </div>
  );
}

function TripDialog({ trip, stores, isPending, error, onSubmit, onClose }: {
  trip?: GroceryTrip;
  stores: { id: number; name: string }[];
  isPending: boolean;
  error: string | null;
  onSubmit: (trip: { date: string; label: string | null; store_id: number | null }) => void;
  onClose: () => void;
}) {
  useEscapeToClose(onClose);
  const [date, setDate] = useState(() => trip?.date ?? toIsoDate(new Date()));
  const [label, setLabel] = useState(trip?.label ?? "");
  const [storeId, setStoreId] = useState<string>(trip?.store_id != null ? String(trip.store_id) : ANY_STORE);
  const inputClass = "w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 rounded-lg px-2 py-1.5 text-sm mb-2";

  return (
    <>
      <div className="fixed inset-0 bg-black/30 z-40" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
        <form
          className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl w-full max-w-xs p-4 pointer-events-auto"
          onSubmit={(e) => {
            e.preventDefault();
            if (!date || isPending) return;
            onSubmit({ date, label: label.trim() || null, store_id: storeId === ANY_STORE ? null : Number(storeId) });
          }}
        >
          <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 mb-3">{trip ? "Edit trip" : "New trip"}</h2>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (optional)"
            autoFocus
            className={inputClass}
          />
          <select value={storeId} onChange={(e) => setStoreId(e.target.value)} className={inputClass}>
            <option value={ANY_STORE}>Any store</option>
            {stores.map((store) => (
              <option key={store.id} value={store.id}>
                {store.name}
              </option>
            ))}
          </select>
          {error && <p className="text-xs text-red-500 mb-2">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 text-sm py-2 rounded-lg border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="flex-1 text-sm py-2 rounded-lg text-white bg-blue-500 hover:bg-blue-600 disabled:opacity-40"
            >
              {isPending ? "..." : trip ? "Save" : "Add trip"}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}

/** Pool grouped by store, trips as their own columns - dragging an
 * entry between them is the whole feature. Each trip is assigned AT
 * MOST one store (see design discussion - revised from an earlier
 * any-store-with-a-filter design: one store per trip is closer to how
 * shopping trips actually work, and it means a trip can actually
 * REJECT an incompatible drop rather than silently accepting anything
 * with just a filter to sort it out visually afterward). Plain native
 * HTML5 drag-and-drop, not a touch-aware library - this is PC-only.
 *
 * Placeholder entries (see design discussion: the hot dog buns
 * example) have no real item/stores yet, so they always land in the
 * "Any store" bucket and are always drag-compatible with every trip -
 * "resolving" one into a real item happens right in its own card, not
 * a separate flow. Deliberately no hard gate blocking a trip's
 * deletion while it still has unresolved placeholders in it (see
 * design discussion) - the badge is the whole mechanism for now; a
 * blocking gate is easy to add later if the badge alone turns out not
 * to be enough in practice. */
export function GroceryListPage() {
  const entriesQuery = useGroceryEntries();
  const tripsQuery = useTrips();
  const storesQuery = useGroceryStores();
  const updateEntry = useUpdateGroceryEntry();
  const deleteEntry = useDeleteGroceryEntry();
  const createTrip = useCreateTrip();
  const deleteTrip = useDeleteTrip();
  const updateTrip = useUpdateTrip();
  const completeTrip = useCompleteTrip();

  const [draggedEntryId, setDraggedEntryId] = useState<number | null>(null);
  const [showNewTrip, setShowNewTrip] = useState(false);
  const [editingTrip, setEditingTrip] = useState<GroceryTrip | null>(null);
  const [dropError, setDropError] = useState<string | null>(null);
  const [completingTripId, setCompletingTripId] = useState<number | null>(null);

  if (entriesQuery.isLoading || tripsQuery.isLoading) {
    return <div className="p-8 text-center text-gray-400 dark:text-gray-400">Loading...</div>;
  }

  const entries = entriesQuery.data ?? [];
  const trips = tripsQuery.data ?? [];

  const poolEntries = entries.filter((e) => e.trip_id == null);
  const poolByStore = new Map<string, { name: string; entries: GroceryListEntry[] }>();
  for (const entry of poolEntries) {
    if (entry.grocery_stores.length === 0) {
      const bucket = poolByStore.get(ANY_STORE) ?? { name: "Any store", entries: [] };
      bucket.entries.push(entry);
      poolByStore.set(ANY_STORE, bucket);
    } else {
      for (const store of entry.grocery_stores) {
        const key = String(store.id);
        const bucket = poolByStore.get(key) ?? { name: store.name, entries: [] };
        bucket.entries.push(entry);
        poolByStore.set(key, bucket);
      }
    }
  }

  function handleDragStart(e: React.DragEvent, entry: GroceryListEntry) {
    setDraggedEntryId(entry.id);
    e.dataTransfer.setData("text/plain", String(entry.id));
  }

  function handleDrop(e: React.DragEvent, tripId: number | null, tripStoreId: number | null) {
    e.preventDefault();
    setDropError(null);
    const entryId = draggedEntryId ?? Number(e.dataTransfer.getData("text/plain"));
    if (!entryId) return;
    const entry = entries.find((en) => en.id === entryId);
    if (tripId != null && entry && !isCompatible(entry, tripStoreId)) {
      setDropError(`"${entry.item_name}" isn't carried by this trip's store.`);
      setDraggedEntryId(null);
      return;
    }
    updateEntry.mutate({ entryId, tripId });
    setDraggedEntryId(null);
  }

  const cardClass = "bg-white dark:bg-gray-800 rounded-2xl shadow-sm p-3";

  return (
    <div className="max-w-[2000px] mx-auto p-4">
      <h1 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-4">Grocery List</h1>
      {dropError && (
        <div className="text-xs text-amber-600 dark:text-amber-400 mb-2 bg-amber-50 dark:bg-amber-900/20 rounded-lg px-3 py-2">
          {dropError}
        </div>
      )}

      <div className="grid grid-cols-[280px_1fr] gap-4 h-[calc(100vh-10rem)] min-h-[24rem]">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => handleDrop(e, null, null)}
          className={`${cardClass} flex flex-col min-h-0`}
        >
          <h2 className="text-xs text-gray-400 dark:text-gray-400 uppercase tracking-wide mb-2 shrink-0">Not yet planned</h2>
          <AddToPoolSearch />
          <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            {poolByStore.size === 0 && <div className="text-sm text-gray-400 dark:text-gray-400 py-4 text-center">Nothing here</div>}
            {Array.from(poolByStore.entries()).map(([key, bucket]) => (
              <div key={key} className="mb-3">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-300 mb-1">{bucket.name}</div>
                {bucket.entries.map((entry) => (
                  <EntryCard
                    key={entry.id}
                    entry={entry}
                    onDragStart={handleDragStart}
                    onDelete={(e) => deleteEntry.mutate(e.id)}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className={`${cardClass} flex flex-col min-h-0 min-w-0`}>
          <div className="flex items-center justify-between mb-2 shrink-0">
            <h2 className="text-xs text-gray-400 dark:text-gray-400 uppercase tracking-wide">Trips</h2>
            <button
              onClick={() => setShowNewTrip(true)}
              aria-label="New trip"
              className="w-6 h-6 rounded-full bg-gray-200 dark:bg-gray-600 hover:bg-gray-300 dark:hover:bg-gray-500 flex items-center justify-center text-gray-600 dark:text-gray-200"
            >
              <PlusIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {trips.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-gray-400 dark:text-gray-400">
              No trips yet - use + to plan one
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex gap-3 overflow-x-auto pb-1">
              {trips.map((trip) => {
                const tripEntries = entries.filter((e) => e.trip_id === trip.id);

                return (
                  <div
                    key={trip.id}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => handleDrop(e, trip.id, trip.store_id)}
                    className="bg-gray-50 dark:bg-gray-900/40 rounded-xl p-2 min-w-[240px] flex-1 flex flex-col min-h-0"
                  >
                    <div className="flex items-start justify-between mb-2 shrink-0">
                      <div>
                        <div className="flex items-center gap-1 text-sm font-semibold text-gray-800 dark:text-gray-100">
                          {trip.label || trip.date}
                          <button
                            onClick={() => {
                              updateTrip.reset();
                              setEditingTrip(trip);
                            }}
                            className="p-0.5 rounded text-gray-300 dark:text-gray-500 hover:text-blue-500 dark:hover:text-blue-400"
                            aria-label="Edit trip"
                            title="Edit date, label or store"
                          >
                            <PencilIcon className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-xs text-gray-400 dark:text-gray-400">
                          {trip.label && `${trip.date} - `}
                          {trip.store?.name ?? "Any store"}
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          onClick={() => setCompletingTripId(trip.id)}
                          className="p-1 rounded text-gray-400 dark:text-gray-400 hover:text-green-600 dark:hover:text-green-400 hover:bg-gray-100 dark:hover:bg-gray-700"
                          aria-label="Complete trip"
                          title="Mark trip as complete"
                        >
                          <CheckIcon />
                        </button>
                        <button
                          onClick={() => deleteTrip.mutate(trip.id)}
                          className="text-gray-300 dark:text-gray-500 hover:text-red-500 text-sm px-1"
                          aria-label="Delete trip (items return to the list)"
                          title="Delete trip (items return to the list)"
                        >
                          &times;
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto pr-1">
                      {tripEntries.length === 0 && (
                        <div className="text-xs text-gray-400 dark:text-gray-400 py-4 text-center">Drag items here</div>
                      )}
                      {tripEntries.map((entry) => (
                        <EntryCard
                          key={entry.id}
                          entry={entry}
                          tinted
                          deleteLabel="Return to list"
                          onDragStart={handleDragStart}
                          onDelete={(e) => updateEntry.mutate({ entryId: e.id, tripId: null })}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {completingTripId != null && (
        <ConfirmDialog
          title="Complete this trip?"
          message={`Everything planned for it (${entries.filter((e) => e.trip_id === completingTripId).length} items) is treated as bought and removed from the list.`}
          confirmLabel="Complete"
          isPending={completeTrip.isPending}
          error={completeTrip.isError ? (completeTrip.error as Error).message : null}
          onCancel={() => setCompletingTripId(null)}
          onConfirm={() => completeTrip.mutate(completingTripId, { onSuccess: () => setCompletingTripId(null) })}
        />
      )}

      {showNewTrip && (
        <TripDialog
          stores={storesQuery.data ?? []}
          isPending={createTrip.isPending}
          error={createTrip.isError ? (createTrip.error as Error).message : null}
          onClose={() => setShowNewTrip(false)}
          onSubmit={(trip) => createTrip.mutate(trip, { onSuccess: () => setShowNewTrip(false) })}
        />
      )}

      {editingTrip && (
        <TripDialog
          key={editingTrip.id}
          trip={editingTrip}
          stores={storesQuery.data ?? []}
          isPending={updateTrip.isPending}
          error={updateTrip.isError ? (updateTrip.error as Error).message : null}
          onClose={() => setEditingTrip(null)}
          onSubmit={(patch) =>
            updateTrip.mutate({ tripId: editingTrip.id, ...patch }, { onSuccess: () => setEditingTrip(null) })
          }
        />
      )}
    </div>
  );
}