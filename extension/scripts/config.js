const config = {
  backendUrl: "https://ongoua-waplus.netlify.app",
  // Délai laissé au téléphone pour prendre en charge une demande
  pendingTimeout: 60 * 1000,
  // Délai après lequel un transfert en cours peut être débloqué à la main
  stuckTimeout: 5 * 60 * 1000,

  // Seuls points d'ancrage dans le DOM de WhatsApp
  appReadySelector: "#pane-side",
  attachButtonSelector: "#main footer [aria-haspopup=menu][aria-expanded=true]",
  menuItemSelector: "[role=menu] [role=menuitem]",
};

export { config };
