import PartnerHeader from "./PartnerHeader";
import PartnerSidebar from "./PartnerSidebar";

export default function PartnerPortalLayout({
  showHeader = true,
  sidebarOpen,
  onToggleSidebar,
  onCloseSidebar,
  statusLabel,
  isAccountActive,
  unreadNotifCount,
  onOpenNotifications,
  onLogout,
  navTabs,
  activeTab,
  onSelectTab,
  onLockedTabClick,
  accountName,
  accountStatus,
  authorizedModes,
  activeMode,
  onSelectMode,
  children,
}) {
  return (
    <div className="theme-page min-h-screen flex flex-col relative">
      {showHeader && (
        <PartnerHeader
          sidebarOpen={sidebarOpen}
          onToggleSidebar={onToggleSidebar}
          statusLabel={statusLabel}
          isAccountActive={isAccountActive}
          unreadNotifCount={unreadNotifCount}
          onOpenNotifications={onOpenNotifications}
          onLogout={onLogout}
          authorizedModes={authorizedModes}
          activeMode={activeMode}
          onSelectMode={onSelectMode}
        />
      )}

      <PartnerSidebar
        open={sidebarOpen}
        onClose={onCloseSidebar}
        navTabs={navTabs}
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        onLockedTabClick={onLockedTabClick}
        accountName={accountName}
        accountStatus={accountStatus}
        isAccountActive={isAccountActive}
        onLogout={onLogout}
        authorizedModes={authorizedModes}
        activeMode={activeMode}
        onSelectMode={onSelectMode}
      />

      {children}
    </div>
  );
}
