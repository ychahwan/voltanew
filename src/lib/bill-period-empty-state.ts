type BillPeriodNoticeInput = {
  searchInput: string;
  search: string;
  hasFilters: boolean;
};

/** Only replace the table with the period notice when no search/filter is active. */
export function shouldShowBillPeriodNotice({
  searchInput,
  search,
  hasFilters,
}: BillPeriodNoticeInput): boolean {
  return !searchInput.trim() && !search.trim() && !hasFilters;
}
