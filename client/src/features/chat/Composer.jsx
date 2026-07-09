export function Composer({ value, onChange, onSubmit, onCancel, isLocked, canCancel, error }) {
  return (
    <section className="sticky bottom-0 border-t border-slate-200 bg-paper/95 px-4 py-4 backdrop-blur">
      <form className="mx-auto flex max-w-3xl items-end gap-3" onSubmit={onSubmit}>
        <textarea
          className="max-h-44 min-h-14 flex-1 resize-y rounded-xl border border-slate-200 bg-white px-4 py-3 text-base leading-7 text-slate-900 shadow-sm focus:border-slate-400 focus:outline-none focus:ring-0"
          value={value}
          disabled={isLocked}
          onChange={(event) => onChange(event.target.value)}
          maxLength={2000}
          required
          placeholder="Ask the council..."
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {canCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="focus-ring rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-bold text-red-700 shadow-sm"
          >
            Cancel
          </button>
        ) : null}
        <button
          type="submit"
          disabled={isLocked || value.trim().length === 0}
          className="focus-ring rounded-xl bg-ink px-5 py-2.5 text-sm font-bold text-white shadow-sm disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          Send
        </button>
      </form>
      {error ? <p className="mx-auto mt-3 max-w-3xl text-sm font-semibold text-red-700">{error}</p> : null}
    </section>
  );
}
