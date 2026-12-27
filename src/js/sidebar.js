const SIDEBAR_STORAGE_KEY = 'theglobe-sidebar-collapsed';

document.querySelectorAll('.sidebar').forEach((sidebar) => {
    const toggle = sidebar.querySelector('.menu-toggle, .btn-menu-toggle');
    if (!toggle) return;

    const setCollapsed = (collapsed) => {
        sidebar.classList.toggle('sidebar-collapsed', collapsed);
        toggle.setAttribute('aria-expanded', String(!collapsed));
        toggle.setAttribute('aria-label', collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral');
        toggle.title = collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral';
    };

    setCollapsed(localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true');
    toggle.addEventListener('click', () => {
        const collapsed = !sidebar.classList.contains('sidebar-collapsed');
        setCollapsed(collapsed);
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
    });
});
