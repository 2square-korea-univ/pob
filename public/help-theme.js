(() => {
  const root = document.documentElement;
  const hour = new Date().getHours();
  if (hour < 5 || hour >= 20) root.dataset.night = 'true';
  try {
    const theme = localStorage.getItem('haru.theme.id');
    if (theme === 'hunter' || theme === 'murim') root.dataset.theme = theme;
  } catch {
    // 저장소를 막은 브라우저에서도 문의와 삭제 안내는 열려야 한다.
  }
})();
