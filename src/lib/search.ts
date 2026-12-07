/** Opens the Ctrl+K search from anywhere (the top bar's search box uses it). */
export const OPEN_SEARCH = 'tt-open-search'
export const openSearch = () => window.dispatchEvent(new Event(OPEN_SEARCH))
