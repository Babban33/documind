// Playwright reads `performance` through the debugger, which can interrupt the application at any
// moment. If Node is just loading it then, it stays undefined, and the window cannot be opened.
// Without a debugger this cannot happen.
void globalThis.performance;
