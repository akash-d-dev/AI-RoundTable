export function Composer({ value, onChange, onSubmit, onCancel, isLocked, canCancel, error }) {
  return (
    <section className="sticky bottom-0 border-t border-slate-200 bg-paper/95 px-3 py-3 backdrop-blur">
      <form className="mx-auto flex max-w-3xl items-end gap-2" onSubmit={onSubmit}>
        <textarea
          className="focus-ring max-h-36 min-h-12 flex-1 resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-900 shadow-sm"
          value={value}
          disabled={isLocked}
          onChange={(event) => onChange(event.target.value)}
          minLength={12}
          maxLength={8000}
          required
          placeholder="Ask the council..."
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {canCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="focus-ring rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-700 shadow-sm"
          >
            Cancel
          </button>
        ) : null}
        <button
          type="submit"
          disabled={isLocked || value.trim().length < 12}
          className="focus-ring rounded-xl bg-ink px-4 py-2 text-xs font-bold text-white shadow-sm disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          Send
        </button>
      </form>
      {error ? <p className="mx-auto mt-2 max-w-3xl text-xs font-semibold text-red-700">{error}</p> : null}
    </section>
  );
}
