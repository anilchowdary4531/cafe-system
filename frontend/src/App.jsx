import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { IS_MISCONFIGURED_PREVIEW, PREVIEW_CONFIG_ERROR } from "./config";

// ============================
// PUBLIC PAGES
// ============================
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import Landing from "./pages/Landing";
import Terms from "./pages/Terms";
import Privacy from "./pages/Privacy";
import RefundPolicy from "./pages/RefundPolicy";
import ContactUs from "./pages/ContactUs";
import AboutUs from "./pages/AboutUs";
import HelpCenter from "./pages/HelpCenter";
import Pricing from "./pages/Pricing";
import QROrdering from "./pages/QROrdering";
import POSDashboardPage from "./pages/POSDashboardPage";
import ProductAnalytics from "./pages/ProductAnalytics";
import InventoryPage from "./pages/InventoryPage";
import ShippingPolicy from "./pages/ShippingPolicy";
import LegalDisclosure from "./pages/LegalDisclosure";
import DeleteAccount from "./pages/DeleteAccount";
import JekkaRameshProfile from "./pages/JekkaRameshProfile";
import ThamineniAnilKumarProfile from "./pages/ThamineniAnilKumarProfile";
import TobaccoPage from "./pages/TobaccoPage";

import Cart from "./pages/Cart";
import Login from "./pages/Login";
import StaffLoginLink from "./pages/StaffLoginLink";
import Profile from "./pages/Profile";
import ThankYou from "./pages/ThankYou";
import PaymentStatus from "./pages/PaymentStatus";

// ============================
// ADMIN PAGES
// ============================
import Admin from "./pages/Admin";
import Orders from "./pages/Orders";
import Tables from "./pages/Tables";
import Dashboard from "./pages/Dashboard";

// ============================
// LAYOUT + AUTH
// ============================
import AdminLayout from "./layouts/AdminLayout";
import AuthProvider from "./context/AuthContext";
import ProtectedRoute from "./routes/ProtectedRoute";
import SupplierProtectedRoute from "./routes/SupplierProtectedRoute";
import { StaffSocketProvider } from "./context/StaffSocketContext.jsx";
import { CustomerNotificationProvider } from "./context/CustomerNotificationContext.jsx";
import { TableStateProvider } from "./context/TableStateContext.jsx";

// ============================
// OWNER / RESTAURANT PAGES
// ============================
import OwnerDashboard from "./pages/admin/OwnerDashboard";
import OwnerOrders from "./pages/admin/OwnerOrders";
import MenuStudio from "./pages/admin/MenuStudio";
import OwnerTables from "./pages/admin/OwnerTables";
import OwnerReservations from "./pages/admin/OwnerReservations";
import OwnerKitchenLive from "./pages/admin/OwnerKitchenLive";
import OwnerChefs from "./pages/admin/OwnerChefs";
import OwnerAnalytics from "./pages/admin/OwnerAnalytics";
import OwnerMenuReviews from "./pages/admin/OwnerMenuReviews";
import SuperAdminMenuRatings from "./pages/super-admin/SuperAdminMenuRatings";
import OwnerFinance from "./pages/admin/OwnerFinance";
import OwnerStaff from "./pages/admin/OwnerStaff";
import OwnerStaffSchedules from "./pages/admin/OwnerStaffSchedules";
import OwnerStaffAttendance from "./pages/admin/OwnerStaffAttendance";
import OwnerStaffTasks from "./pages/admin/OwnerStaffTasks";
import StaffDashboard from "./pages/staff/StaffDashboard";
import OwnerSettings from "./pages/admin/OwnerSettings";
import OwnerNotifications from "./pages/admin/OwnerNotifications";
import OwnerPayLater from "./pages/admin/OwnerPayLater";
import OwnerInventory from "./pages/admin/OwnerInventory";
import OwnerShiftManager from "./pages/admin/OwnerShiftManager";
import OwnerReports from "./pages/admin/OwnerReports";
import SeniorChefDashboard from "./pages/kitchen/SeniorChefDashboard";
import KitchenSettings from "./pages/kitchen/KitchenSettings";
import KitchenOrders from "./pages/kitchen/KitchenOrders";
import KitchenTables from "./pages/kitchen/KitchenTables";
import KitchenInventory from "./pages/kitchen/KitchenInventory";
import KitchenReservations from "./pages/kitchen/KitchenReservations";
import OwnerAuditLogs from "./pages/admin/OwnerAuditLogs";
import OwnerCustomerManager from "./pages/admin/OwnerCustomerManager";
import OwnerCustomerDetail from "./pages/admin/OwnerCustomerDetail";
import OwnerDiscounts from "./pages/admin/OwnerDiscounts";
import OwnerLoyalty from "./pages/admin/OwnerLoyalty";
import RestaurantPublicMenu from "./pages/restaurant/RestaurantPublicMenu";
import RestaurantMenu from "./pages/restaurant/RestaurantMenu";
import SuperAdminDashboard from "./pages/super-admin/SuperAdminDashboard";
import SuperAdminCreateRestaurant from "./pages/super-admin/SuperAdminCreateRestaurant";
import SuperAdminUsers from "./pages/super-admin/SuperAdminUsers";
import SuperAdminSettings from "./pages/super-admin/SuperAdminSettings";
import SuperAdminCategories from "./pages/super-admin/SuperAdminCategories";
import SuperAdminBanners from "./pages/super-admin/SuperAdminBanners";
import SuperAdminRestaurantProfiles from "./pages/super-admin/SuperAdminRestaurantProfiles";
import SuperAdminRestaurantMap from "./pages/super-admin/SuperAdminRestaurantMap";
import SuperAdminWalletManagement from "./pages/super-admin/SuperAdminWalletManagement";
import SupplierLogin from "./pages/supplier/SupplierLogin";
import SupplierDashboard from "./pages/supplier/SupplierDashboard";
import OwnerSupplyMarketplace from "./pages/admin/OwnerSupplyMarketplace";
import OwnerSupplyChainIntelligence from "./pages/admin/OwnerSupplyChainIntelligence";
import OwnerSupplyChainRecipes from "./pages/admin/OwnerSupplyChainRecipes";
import OwnerSupplyChainMarketplace from "./pages/admin/OwnerSupplyChainMarketplace";
import SuperAdminSupplyChain from "./pages/super-admin/SuperAdminSupplyChain";
import SuppliesBannerManagement from "./pages/super-admin/SuppliesBannerManagement";
import SuperAdminShopApplications from "./pages/super-admin/SuperAdminShopApplications";
import ShopRegistration from "./pages/shop/ShopRegistration";
import ShopPendingApproval from "./pages/shop/ShopPendingApproval";
import ShopRejected from "./pages/shop/ShopRejected";
import ShopSuspended from "./pages/shop/ShopSuspended";
import ShopProfile from "./pages/shop/ShopProfile";
import ShopProducts from "./pages/shop/ShopProducts";
import ShopInventory from "./pages/shop/ShopInventory";
import NewOrder from "./pages/admin/NewOrder.jsx";
import PaymentSuccess from "./pages/admin/PaymentSuccess.jsx";
import Kitchen from "./pages/Kitchen.jsx";
import KitchenChefDetail from "./pages/KitchenChefDetail.jsx";
import StaffProfile from "./pages/StaffProfile";
import Server from "./pages/Server.jsx";
import StewardStation from "./pages/staff/StewardStation.jsx";
import CashierStation from "./pages/staff/CashierStation.jsx";
import CleanerStation from "./pages/staff/CleanerStation.jsx";
import SwiperStation from "./pages/staff/SwiperStation.jsx";
import CustomWorkspace from "./pages/staff/CustomWorkspace.jsx";
import StaffProfileView from "./components/StaffProfileView.jsx";
import StaffNotificationsView from "./components/StaffNotificationsView.jsx";

import PrinterSettings from "./pages/admin/PrinterSettings.jsx";
import KotHistoryPage from "./pages/admin/KotHistoryPage.jsx";
import OwnerLayout from "./layouts/OwnerLayout.jsx";
import OwnerDeliveryPartners from "./pages/admin/OwnerDeliveryPartners.jsx";
import OwnerDeliveryManager from "./pages/admin/OwnerDeliveryManager.jsx";
import DriverDeliveryStudio from "./pages/driver/DriverDeliveryStudio.jsx";
import TrackOrderPage from "./pages/customer/TrackOrderPage.jsx";
import CustomerQrLandingPage from "./pages/customer/CustomerQrLandingPage.jsx";
import CustomerDigitalMenuPage from "./pages/customer/CustomerDigitalMenuPage.jsx";
import CustomerShopsDiscovery from "./pages/customer/CustomerShopsDiscovery.jsx";
import CustomerShopCatalogue from "./pages/customer/CustomerShopCatalogue.jsx";
import CustomerShopProductDetail from "./pages/customer/CustomerShopProductDetail.jsx";
import SuppliesMarketplace from "./pages/supplies/SuppliesMarketplace.jsx";
import SupplyProductDetail from "./pages/supplies/SupplyProductDetail.jsx";
import SupplySupplierDetail from "./pages/supplies/SupplySupplierDetail.jsx";
import { UnifiedCartProvider } from "./context/UnifiedCartContext.jsx";
import UnifiedCartDrawer from "./components/cart/UnifiedCartDrawer.jsx";
import UnifiedCheckout from "./pages/UnifiedCheckout.jsx";

export default function App() {
    const location = useLocation();

    return (
        <AuthProvider>
            <StaffSocketProvider>
                <TableStateProvider>
                    <CustomerNotificationProvider>
                        <UnifiedCartProvider>
                        <div className="theme-adaptive min-h-screen">
                        {IS_MISCONFIGURED_PREVIEW && (
                            <div
                                role="alert"
                                className="bg-amber-50 border-b border-amber-300 px-4 py-2 text-xs font-semibold text-amber-900 text-center"
                            >
                                {PREVIEW_CONFIG_ERROR} Production backend fallback is blocked on Preview.
                            </div>
                        )}
                        <Routes>

                    {/* ================================= */}
                    {/* LEGAL & PUBLIC INFO (High Priority) */}
                    {/* ================================= */}
                    <Route path="/legal-disclosure" element={<LegalDisclosure />} />
                    <Route path="/legal-disclosure/*" element={<LegalDisclosure />} />
                    <Route path="/legal-info" element={<LegalDisclosure />} />
                    <Route path="/legal" element={<LegalDisclosure />} />
                    <Route path="/legal/*" element={<LegalDisclosure />} />

                    {/* ================================= */}
                    {/* PUBLIC CUSTOMER ROUTES */}
                    {/* ================================= */}
                    <Route path="/terms" element={<Terms />} />
                    <Route path="/privacy" element={<Privacy />} />
                    <Route path="/refund-policy" element={<RefundPolicy />} />
                    <Route path="/shipping-policy" element={<ShippingPolicy />} />
                    <Route path="/contact-us" element={<ContactUs />} />
                    <Route path="/about" element={<Navigate to="/about-us" replace />} />
                    <Route path="/about-us" element={<AboutUs />} />
                    <Route path="/about/jekka-ramesh" element={<JekkaRameshProfile />} />
                    <Route path="/about/thamineni-anil-kumar" element={<ThamineniAnilKumarProfile />} />
                    <Route path="/help-center" element={<HelpCenter />} />
                    <Route path="/delete-account" element={<DeleteAccount />} />
                    <Route path="/pricing" element={<Pricing />} />
                    <Route path="/qr-ordering" element={<QROrdering />} />
                    <Route path="/pos-dashboard" element={<POSDashboardPage />} />
                    <Route path="/analytics" element={<ProductAnalytics />} />
                    <Route path="/inventory" element={<InventoryPage />} />
                    <Route path="/" element={<Landing />} />

                    <Route
                        path="/cart"
                        element={
                            <>
                                <Navbar />
                                <Cart />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/login"
                        element={
                            <>
                                <Login />
                                <Footer />
                            </>
                        }
                    />

                    <Route path="/staff-login" element={<StaffLoginLink />} />
                    <Route path="/profile" element={<Navigate to={`/profile/overview${location.search || ""}`} replace />} />
                    <Route
                        path="/profile/overview"
                        element={
                            <>
                                <Navbar />
                                <Profile section="overview" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/order-history"
                        element={
                            <>
                                <Navbar />
                                <Profile section="orders" />
                                <Footer />
                            </>
                        }
                        />
                    <Route path="/profile/orders" element={<Navigate to={`/profile/order-history${location.search || ""}`} replace />} />
                    <Route
                        path="/profile/addresses"
                        element={
                            <>
                                <Navbar />
                                <Profile section="addresses" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/orders/:id"
                        element={
                            <>
                                <Navbar />
                                <Profile section="ordersdetail" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/wallet"
                        element={
                            <>
                                <Navbar />
                                <Profile section="wallet" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/pay-later"
                        element={
                            <>
                                <Navbar />
                                <Profile section="pay-later" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/pay-later/:accountId"
                        element={
                            <>
                                <Navbar />
                                <Profile section="pay-later-detail" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/notifications"
                        element={
                            <>
                                <Navbar />
                                <Profile section="notifications" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/edit"
                        element={
                            <>
                                <Navbar />
                                <Profile section="edit" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/favorites"
                        element={
                            <>
                                <Navbar />
                                <Profile section="favorites" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/loyalty"
                        element={
                            <>
                                <Navbar />
                                <Profile section="loyalty" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/offers"
                        element={
                            <>
                                <Navbar />
                                <Profile section="offers" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/reservations"
                        element={
                            <>
                                <Navbar />
                                <Profile section="reservations" />
                                <Footer />
                            </>
                        }
                    />
                    <Route
                        path="/profile/settings"
                        element={
                            <>
                                <Navbar />
                                <Profile section="settings" />
                                <Footer />
                            </>
                        }
                    />


                    {/* Backward compatible alias */}
                    <Route path="/orders/history" element={<Navigate to="/profile/order-history" replace />} />

                    <Route
                        path="/orders/thank-you"
                        element={
                            <>
                                <Navbar />
                                <ThankYou />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/payment-status"
                        element={
                            <>
                                <Navbar />
                                <PaymentStatus />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/payment-status/:orderId"
                        element={
                            <>
                                <Navbar />
                                <PaymentStatus />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/orders/:orderId/track"
                        element={
                            <>
                                <Navbar />
                                <TrackOrderPage />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/driver/deliveries"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER", "STAFF", "DRIVER"]}>
                                <DriverDeliveryStudio />
                            </ProtectedRoute>
                        }
                    />

                    <Route path="/tobacco" element={<TobaccoPage />} />

                    {/* ================================= */}
                    {/* STAFF REAL-TIME PAGES */}
                    {/* ================================= */}

                    <Route
                        path="/admin/new-order"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CASHIER", "WAITER", "STAFF"]}>
                                <NewOrder />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/admin/payment-success"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CASHIER", "WAITER", "STAFF"]}>
                                <PaymentSuccess />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/kitchen/dashboard"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <SeniorChefDashboard />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/settings"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <KitchenSettings />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/orders"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <KitchenOrders />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/tables"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <KitchenTables />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/inventory"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <KitchenInventory />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/reservations"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <KitchenReservations />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <Kitchen />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/history"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <Kitchen />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/profile"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <Kitchen />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/notifications"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <Kitchen />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/print-failures"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <Kitchen />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/chef/:chefId"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]}>
                                <KitchenChefDetail />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/chef/:chefId/history"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]}>
                                <KitchenChefDetail />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/chef/:chefId/settings"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]}>
                                <KitchenChefDetail />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/staff/profile/:staffId"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF", "WAITER", "CASHIER", "STAFF"]}>
                                <StaffProfile />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/kitchen/assigned-items"
                        element={<Navigate to="/kitchen" replace />}
                    />
                    <Route
                        path="/kitchen/assignment-history"
                        element={<Navigate to="/kitchen" replace />}
                    />

                    <Route
                        path="/waiter"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                                <Server />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/waiter/profile"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                                <Server />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/waiter/notifications"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                                <Server />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/server"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                                <Server />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/server/history"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                                <Server />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/server/settings"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                                <Server />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/server/profile"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                                <Server />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/server/notifications"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                                <Server />
                            </ProtectedRoute>
                        }
                    />

                    {/* ================================= */}
                    {/* STAFF STATIONS & WORKSPACES (Designations 4-9) */}
                    {/* ================================= */}
                    <Route
                        path="/staff/steward"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "STEWARD", "STAFF"]}>
                                <StewardStation />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/staff/cashier"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CASHIER", "STAFF"]}>
                                <CashierStation />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/staff/cleaner"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CLEANER", "STEWARD", "STAFF"]}>
                                <CleanerStation />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/staff/swiper"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "SWIPER", "CASHIER", "WAITER", "STAFF"]}>
                                <SwiperStation />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/staff/workspace"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "STAFF", "STEWARD", "CLEANER", "SWIPER", "CASHIER", "WAITER", "CHEF"]}>
                                <CustomWorkspace />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/staff/profile"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CHEF", "CASHIER", "STEWARD", "CLEANER", "SWIPER", "STAFF"]}>
                                <StaffProfileView />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/staff/settings"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CHEF", "CASHIER", "STEWARD", "CLEANER", "SWIPER", "STAFF"]}>
                                <StaffProfileView title="Staff Settings" />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/staff/notifications"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CHEF", "CASHIER", "STEWARD", "CLEANER", "SWIPER", "STAFF"]}>
                                <StaffNotificationsView />
                            </ProtectedRoute>
                        }
                    />

                    {/* ================================= */}
                    {/* RESTAURANT CUSTOMER MENU */}
                    {/* ================================= */}

                    <Route path="/r/:slug" element={<Landing />} />
                    <Route path="/shops" element={<CustomerShopsDiscovery />} />
                    <Route path="/shops/:shopId" element={<CustomerShopCatalogue />} />
                    <Route path="/shops/:shopId/products/:productId" element={<CustomerShopProductDetail />} />
                    <Route path="/supplies" element={<SuppliesMarketplace />} />
                    <Route path="/supplies/category/:categoryId" element={<SuppliesMarketplace />} />
                    <Route path="/supplies/product/:productId" element={<SupplyProductDetail />} />
                    <Route path="/supplies/supplier/:supplierId" element={<SupplySupplierDetail />} />
                    <Route path="/checkout" element={<UnifiedCheckout />} />
                    <Route path="/r/:slug/tobacco" element={<TobaccoPage />} />
                    <Route path="/r/:slug/menu" element={<RestaurantPublicMenu key={`${location.pathname}${location.search}`} />} />
                    <Route path="/m/:slug/tobacco" element={<TobaccoPage />} />
                    <Route path="/m/:slug/:table/tobacco" element={<TobaccoPage />} />
                    <Route path="/m/:slug/:table?" element={<RestaurantMenu key={`${location.pathname}${location.search}`} />} />
                    <Route path="/debug/menu/:slug/:table?" element={<RestaurantMenu key={`${location.pathname}${location.search}`} />} />
                    <Route path="/order/table/:token/tobacco" element={<TobaccoPage />} />
                    <Route path="/order/table/:token" element={<CustomerQrLandingPage />} />
                    <Route path="/menu/:token/tobacco" element={<TobaccoPage />} />
                    <Route path="/menu/:token" element={<CustomerDigitalMenuPage />} />

                    {/* ================================= */}
                    {/* SUPER ADMIN PANEL */}
                    {/* ================================= */}

                    <Route
                        path="/super-admin"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminDashboard />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/restaurant-profiles"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminRestaurantProfiles />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/restaurant-map"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminRestaurantMap />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/restaurants"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminRestaurantProfiles />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/menu-ratings"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminMenuRatings />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/wallets"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminWalletManagement />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/create-restaurant"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminCreateRestaurant />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/users"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminUsers />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/staff"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminUsers />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/customers"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminUsers />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/categories"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminCategories />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/banners"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminBanners />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/settings"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminSettings />
                            </ProtectedRoute>
                        }
                    />

                    {/* ================================= */}
                    {/* OWNER PANEL */}
                    {/* ================================= */}

                    <Route
                        path="/owner"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF", "CASHIER"]}>
                                <OwnerLayout />
                            </ProtectedRoute>
                        }
                    >
                        <Route index element={<OwnerDashboard />} />
                        <Route path="billing" element={<NewOrder />} />
                        <Route path="billing-desk" element={<NewOrder />} />
                        <Route path="new-order" element={<NewOrder />} />
                        <Route path="pos" element={<NewOrder />} />
                        <Route path="orders" element={<OwnerOrders />} />
                        <Route path="online-orders" element={<Navigate to="/owner/kitchen?tab=live" replace />} />
                        <Route path="menu" element={<MenuStudio />} />
                        <Route path="tables" element={<OwnerTables />} />
                        <Route path="reservations" element={<OwnerReservations />} />
                        <Route path="inventory" element={<OwnerInventory />} />
                        <Route path="kitchen" element={<OwnerKitchenLive />} />
                        <Route path="chefs" element={<OwnerChefs />} />
                        <Route path="printers" element={<PrinterSettings />} />
                        <Route path="kot-history" element={<Navigate to="/owner/kitchen?tab=live&view=history" replace />} />
                        <Route path="analytics" element={<OwnerAnalytics />} />
                        <Route path="reviews" element={<OwnerMenuReviews />} />
                        <Route path="reports" element={<OwnerReports />} />
                        <Route path="finance" element={<OwnerFinance />} />
                        <Route path="shifts" element={<OwnerShiftManager />} />
                        <Route path="pay-later" element={<OwnerPayLater />} />
                        <Route path="pay-later/:accountId" element={<OwnerPayLater />} />
                        <Route path="customers" element={<OwnerCustomerManager />} />
                        <Route path="customers/:customerId" element={<OwnerCustomerDetail />} />
                        <Route path="discounts" element={<OwnerDiscounts />} />
                        <Route path="loyalty" element={<OwnerLoyalty />} />
                        <Route path="staff" element={<OwnerStaff />} />
                        <Route path="staff-schedules" element={<OwnerStaffSchedules />} />
                        <Route path="staff-attendance" element={<OwnerStaffAttendance />} />
                        <Route path="staff-tasks" element={<OwnerStaffTasks />} />
                        <Route path="settings" element={<OwnerSettings />} />
                        <Route
                            path="audit-logs"
                            element={
                                <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER"]}>
                                    <OwnerAuditLogs />
                                </ProtectedRoute>
                            }
                        />
                        <Route path="notifications" element={<OwnerNotifications />} />
                        <Route path="supply" element={<OwnerSupplyChainMarketplace />} />
                        <Route path="supply-chain" element={<OwnerSupplyChainIntelligence />} />
                        <Route path="supply-chain/*" element={<OwnerSupplyChainIntelligence />} />
                        <Route path="recipes" element={<OwnerSupplyChainRecipes />} />
                        <Route path="inventory/recipes" element={<OwnerSupplyChainRecipes />} />
                        <Route path="delivery" element={<OwnerDeliveryManager />} />
                        <Route path="delivery-partners" element={<OwnerDeliveryPartners />} />
                        <Route path="driver-portal" element={<DriverDeliveryStudio />} />
                    </Route>
                    <Route
                        path="/staff/dashboard"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF", "WAITER", "CASHIER", "STAFF"]}>
                                <StaffDashboard />
                            </ProtectedRoute>
                        }
                    />

                    {/* ================================= */}
                    {/* SUPPLIER PORTAL ROUTES */}
                    {/* ================================= */}
                    <Route path="/supplier/login" element={<SupplierLogin />} />
                    <Route path="/supplier/register" element={<SupplierLogin />} />
                    <Route
                        path="/supplier"
                        element={
                            <SupplierProtectedRoute>
                                <SupplierDashboard />
                            </SupplierProtectedRoute>
                        }
                    />
                    <Route
                        path="/partner"
                        element={
                            <SupplierProtectedRoute>
                                <SupplierDashboard />
                            </SupplierProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/supply"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminSupplyChain />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/supplies-banners"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuppliesBannerManagement />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/super-admin/shops"
                        element={
                            <ProtectedRoute role="SUPER_ADMIN">
                                <SuperAdminShopApplications />
                            </ProtectedRoute>
                        }
                    />
                    <Route path="/shop/register" element={<ShopRegistration />} />
                    <Route
                        path="/shop/pending-approval"
                        element={
                            <SupplierProtectedRoute allowMerchant>
                                <ShopPendingApproval />
                            </SupplierProtectedRoute>
                        }
                    />
                    <Route
                        path="/shop/rejected"
                        element={
                            <SupplierProtectedRoute allowMerchant>
                                <ShopRejected />
                            </SupplierProtectedRoute>
                        }
                    />
                    <Route
                        path="/shop/suspended"
                        element={
                            <SupplierProtectedRoute allowMerchant>
                                <ShopSuspended />
                            </SupplierProtectedRoute>
                        }
                    />
                    <Route
                        path="/shop/profile"
                        element={
                            <SupplierProtectedRoute allowMerchant>
                                <ShopProfile />
                            </SupplierProtectedRoute>
                        }
                    />
                    <Route
                        path="/shop/products"
                        element={
                            <SupplierProtectedRoute allowMerchant>
                                <ShopProducts />
                            </SupplierProtectedRoute>
                        }
                    />
                    <Route
                        path="/shop/inventory"
                        element={
                            <SupplierProtectedRoute allowMerchant>
                                <ShopInventory />
                            </SupplierProtectedRoute>
                        }
                    />


                    {/* ================================= */}
                    {/* ADMIN PROTECTED ROUTES */}
                    {/* ================================= */}

                    <Route
                        path="/admin/*"
                        element={
                            <ProtectedRoute role="admin">
                                <AdminLayout />
                            </ProtectedRoute>
                        }
                    >
                        <Route index element={<Dashboard />} />
                        <Route path="menu" element={<Admin />} />
                        <Route path="orders" element={<Orders />} />
                        <Route path="tables" element={<Tables />} />
                    </Route>

                    {/* ================================= */}
                    {/* 404 FALLBACK - KEEP LAST */}
                    {/* ================================= */}

                    <Route
                        path="*"
                        element={
                            <div className="h-screen flex items-center justify-center text-3xl font-bold">
                                404 - Page Not Found
                            </div>
                        }
                    />

                    </Routes>
                    <UnifiedCartDrawer />
                </div>
                        </UnifiedCartProvider>
                </CustomerNotificationProvider>
                </TableStateProvider>
            </StaffSocketProvider>
        </AuthProvider>
    );
}
