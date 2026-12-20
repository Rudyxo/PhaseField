const symbols: Record<string,string> = {
  desk:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  chart:'<path d="M3 3v16a2 2 0 0 0 2 2h16M8 15v-4m5 4V5m5 10V8"/>',
  users:'<circle cx="9" cy="7" r="4"/><path d="M2 21v-2q0-5 7-5t7 5v2M16 3.5a4 4 0 0 1 0 7.5m2 4q4 1 4 5"/>',
  down:'<path d="m6 9 6 6 6-6"/>', right:'<path d="m9 6 6 6-6 6"/>', left:'<path d="m15 6-6 6 6 6"/>',
  arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
  plus:'<path d="M5 12h14M12 5v14"/>',
  package:'<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5"/>',
  store:'<path d="M4 11v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9M4 3h16l2 6a3.33 3.33 0 0 1-6.66 0A3.34 3.34 0 0 1 8.66 9 3.33 3.33 0 0 1 2 9zM9 21v-6h6v6M8.66 9l.84-6m5 0 .84 6"/>',
  pin:'<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/>',
  route:'<circle cx="5" cy="17" r="3"/><circle cx="19" cy="6" r="3"/><path d="M8 17h10a3 3 0 0 0 0-6H6a3 3 0 0 1 0-6h4"/>',
  cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  cart:'<path d="M2 3h3l2.6 12.1a1 1 0 0 0 1 .9h9.6a1 1 0 0 0 1-.8L22 7H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
  wallet:'<path d="M20 8V5a2 2 0 0 0-2-2H5.5a2.5 2.5 0 0 0 0 5H20a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6M21 12h-5a2 2 0 0 0 0 4h5"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  search:'<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  x:'<path d="m6 6 12 12M6 18 18 6"/>',
  reset:'<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>',
  alert:'<path d="M10 4q2-3 4 0l8 14q1 3-2 3H4q-3 0-2-3zM12 9v5m0 3v.1"/>',
  flag:'<path d="M5 22V4c5-5 9 5 15 0v11c-6 5-10-5-15 0"/>',
  pulse:'<path d="M2 12h5l3-9 4 18 3-9h5"/>',
  list:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 9h6m-6 4h6m-6 4h3"/>',
  db:'<ellipse cx="12" cy="5" rx="8.5" ry="3"/><path d="M3.5 5v14a8.5 3 0 0 0 17 0V5M3.5 12a8.5 3 0 0 0 17 0"/>'
}
export const icon = (name:string, size=18) =>
  '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+symbols[name]+'</svg>'
