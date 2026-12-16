import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi, beforeEach } from "vitest";
import OwnerAnalytics from "../pages/admin/OwnerAnalytics";
import { api } from "../utils/apiClient";
import axios from "axios";

// Mock Recharts for headless JSDOM testing
vi.mock("recharts", () => ({
    ResponsiveContainer: ({ children }) => <div className="recharts-responsive-container">{children}</div>,
    AreaChart: ({ children }) => <div data-testid="area-chart">{children}</div>,
    Area: () => <div data-testid="area" />,
    XAxis: () => <div data-testid="x-axis" />,
    YAxis: () => <div data-testid="y-axis" />,
    Tooltip: () => <div data-testid="tooltip" />,
    PieChart: ({ children }) => <div data-testid="pie-chart">{children}</div>,
    Pie: ({ children }) => <div data-testid="pie">{children}</div>,
    Cell: () => <div data-testid="cell" />,
}));

vi.mock("../components/OwnerMenuButton", () => ({
    default: () => <button data-testid="owner-menu-button">Menu</button>,
}));

vi.mock("../utils/apiClient", () => ({
    api: {
        get: vi.fn(),
    },
}));

vi.mock("axios", () => ({
    default: {
        get: vi.fn(),
    },
}));

const mockAnalyticsData = {
    range: "7d",
    dateDisplayLabel: "Past 7 Days",
    restaurant: {
        id: 1,
        name: "Café King Test",
        timezone: "Asia/Kolkata",
    },
    overview: {
        totalRevenue: 15420.5,
        previousTotalRevenue: 12000,
        revenuePctChange: 28.5,
        totalOrders: 85,
        previousTotalOrders: 70,
        ordersPctChange: 21.4,
        totalCustomers: 64,
        previousTotalCustomers: 50,
        customersPctChange: 28.0,
        avgOrderValue: 181.42,
        previousAvgOrderValue: 171.43,
        aovPctChange: 5.8,
        grossSales: 16000,
        netSales: 15000,
        totalDiscounts: 1000,
        totalTaxes: 420.5,
    },
    realtime: {
        activeQueue: 4,
        delayedTickets: 0,
        avgPrepMinutes: 14.2,
        activeTables: 3,
        totalTables: 10,
        availableTables: 7,
        occupancyRatePct: 30.0,
    },
    tablesAndQr: {
        totalTables: 10,
        occupiedTables: 3,
        availableTables: 7,
        occupancyRatePct: 30.0,
        qrRevenue: 9850,
        qrOrdersCount: 52,
    },
    kitchenFlow: {
        avgPrepTimeMinutes: 14.2,
        delayedOrders: 1,
        delayedOrdersPct: 1.2,
        placed: 2,
        accepted: 1,
        preparing: 3,
        ready: 2,
        delivered: 77,
        totalKOTs: 85,
    },
    paymentMethods: {
        counts: { UPI: 50, CASH: 25, CARD: 10 },
        amounts: { UPI: 9000, CASH: 4500, CARD: 1920.5 },
        successRatePct: 98.8,
    },
    customerStats: {
        totalCustomers: 64,
        newCustomers: 45,
        returningCustomers: 19,
        repeatRatePct: 29.7,
    },
    inventoryStatus: {
        healthyCount: 22,
        lowStockCount: 2,
        outOfStockCount: 0,
        lowStockItems: ["Milk", "Coffee Beans"],
    },
    charts: {
        timeseries: [
            { ts: "2026-10-01", displayDate: "01 Oct", revenue: 2100, orders: 12, customers: 10 },
        ],
        topItems: [
            { name: "Espresso", qty: 40, revenue: 4800 },
        ],
        categories: [
            { name: "Beverages", value: 8000 },
        ],
        tableHeatmap: [
            { tableNo: "T1", orders: 15, revenue: 3200 },
        ],
    },
    staffPerformance: [
        { name: "John Doe", orders: 30, revenue: 5500 },
    ],
    alerts: [
        { id: "all-systems-healthy", title: "All operational systems operating normally", severity: "info" },
    ],
};

describe("OwnerAnalytics Component — UI and Workflow Verification", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.setItem("user", JSON.stringify({ id: 1, role: "OWNER", restaurantId: 1 }));
    });

    it("1. Successfully fetches and displays analytics overview metrics and header", async () => {
        api.get.mockResolvedValueOnce({ data: mockAnalyticsData });

        render(
            <MemoryRouter initialEntries={["/owner/analytics?range=7d"]}>
                <OwnerAnalytics />
            </MemoryRouter>
        );

        // Header
        expect(await screen.findByText(/Café King Test Intelligence/i)).toBeInTheDocument();
        expect(screen.getByText(/ENTERPRISE CONSOLE/i)).toBeInTheDocument();

        // Overview KPI values
        expect(screen.getByText("₹15,420.50")).toBeInTheDocument(); // Revenue
        expect(screen.getByText("85")).toBeInTheDocument(); // Orders
        expect(screen.getByText("64")).toBeInTheDocument(); // Customers
        expect(screen.getByText("₹181.42")).toBeInTheDocument(); // Avg Order Value

        // Quick operational metrics
        expect(screen.getByText(/4 active/i)).toBeInTheDocument(); // Kitchen active queue
        expect(screen.getByText(/3\/10/i)).toBeInTheDocument(); // Table occupancy
    });

    it("2. Displays all 11 navigation section tabs", async () => {
        api.get.mockResolvedValueOnce({ data: mockAnalyticsData });

        render(
            <MemoryRouter initialEntries={["/owner/analytics"]}>
                <OwnerAnalytics />
            </MemoryRouter>
        );

        await screen.findByText(/Café King Test Intelligence/i);

        const expectedTabs = [
            "Overview", "Sales", "Orders", "Tables", "Customers",
            "Menu", "Kitchen", "Payments", "Inventory", "Staff", "Reports"
        ];

        const nav = screen.getByRole("navigation");
        expectedTabs.forEach((tab) => {
            expect(screen.getByRole("navigation").querySelector(`button[type="button"]`)).toBeInTheDocument();
            expect(screen.getAllByRole("button", { name: tab }).length).toBeGreaterThan(0);
        });
    });

    it("3. Displays Date Presets and toggles range on click", async () => {
        api.get.mockResolvedValue({ data: mockAnalyticsData });

        render(
            <MemoryRouter initialEntries={["/owner/analytics?range=7d"]}>
                <OwnerAnalytics />
            </MemoryRouter>
        );

        await screen.findByText(/Café King Test Intelligence/i);

        const todayBtn = screen.getByRole("button", { name: "Today" });
        expect(todayBtn).toBeInTheDocument();

        fireEvent.click(todayBtn);

        await waitFor(() => {
            expect(api.get).toHaveBeenCalledWith(
                "/owner/1/analytics",
                expect.objectContaining({
                    params: expect.objectContaining({ range: "today" }),
                })
            );
        });
    });

    it("4. Switches sections when clicking tabs (e.g. Reports tab)", async () => {
        api.get.mockResolvedValue({ data: mockAnalyticsData });

        render(
            <MemoryRouter initialEntries={["/owner/analytics"]}>
                <OwnerAnalytics />
            </MemoryRouter>
        );

        await screen.findByText(/Café King Test Intelligence/i);

        const reportsTab = screen.getByRole("button", { name: "Reports" });
        fireEvent.click(reportsTab);

        expect(await screen.findByText(/EXECUTIVE REPORT DIRECTORY/i)).toBeInTheDocument();
        expect(screen.getByText("Sales Report")).toBeInTheDocument();
        expect(screen.getByText("KOT Report")).toBeInTheDocument();
    });

    it("5. Displays error banner with Retry button when API fails, and clicking Retry triggers refetch", async () => {
        api.get.mockRejectedValueOnce(new Error("Network connection error"));
        axios.get.mockRejectedValueOnce(new Error("Network connection error"));

        render(
            <MemoryRouter initialEntries={["/owner/analytics"]}>
                <OwnerAnalytics />
            </MemoryRouter>
        );

        const retryBtn = await screen.findByRole("button", { name: /Retry/i });
        expect(retryBtn).toBeInTheDocument();
        expect(screen.getByText(/Network connection error/i)).toBeInTheDocument();

        // Successful response on retry
        api.get.mockResolvedValueOnce({ data: mockAnalyticsData });
        fireEvent.click(retryBtn);

        expect(await screen.findByText("₹15,420.50")).toBeInTheDocument();
    });

    it("6. Refresh button triggers refetch", async () => {
        api.get.mockResolvedValue({ data: mockAnalyticsData });

        render(
            <MemoryRouter initialEntries={["/owner/analytics"]}>
                <OwnerAnalytics />
            </MemoryRouter>
        );

        await screen.findByText(/Café King Test Intelligence/i);

        const refreshBtn = screen.getByRole("button", { name: /Refresh/i });
        fireEvent.click(refreshBtn);

        await waitFor(() => {
            expect(api.get).toHaveBeenCalledTimes(2);
        });
    });

    it("7. Defaults to Today on initial load without range param and supports switching to other periods", async () => {
        const todayMock = {
            ...mockAnalyticsData,
            range: "today",
            dateDisplayLabel: "Today · 15 December 2026",
        };
        api.get.mockResolvedValue({ data: todayMock });

        render(
            <MemoryRouter initialEntries={["/owner/analytics"]}>
                <OwnerAnalytics />
            </MemoryRouter>
        );

        await screen.findByText(/Café King Test Intelligence/i);

        // Initial API request uses range: "today" directly (never "7d")
        expect(api.get).toHaveBeenCalledTimes(1);
        expect(api.get).toHaveBeenCalledWith(
            "/owner/1/analytics",
            expect.objectContaining({
                params: { range: "today" },
            })
        );

        // Today button is highlighted as active and date label reflects Today
        const todayBtn = screen.getByRole("button", { name: "Today" });
        expect(todayBtn.className).toContain("bg-[var(--app-primary)]");
        expect(screen.getByText("Today · 15 December 2026")).toBeInTheDocument();

        // Switching to 7 Days triggers 7d fetch
        fireEvent.click(screen.getByRole("button", { name: "7 Days" }));
        await waitFor(() => {
            expect(api.get).toHaveBeenLastCalledWith(
                "/owner/1/analytics",
                expect.objectContaining({
                    params: { range: "7d" },
                })
            );
        });

        // Switching to Yesterday triggers yesterday fetch
        fireEvent.click(screen.getByRole("button", { name: "Yesterday" }));
        await waitFor(() => {
            expect(api.get).toHaveBeenLastCalledWith(
                "/owner/1/analytics",
                expect.objectContaining({
                    params: { range: "yesterday" },
                })
            );
        });

        // Switching to 30 Days triggers 30d fetch
        fireEvent.click(screen.getByRole("button", { name: "30 Days" }));
        await waitFor(() => {
            expect(api.get).toHaveBeenLastCalledWith(
                "/owner/1/analytics",
                expect.objectContaining({
                    params: { range: "30d" },
                })
            );
        });
    });

    it("8. Menu tab displays Top Selling Items, Lowest Selling Items, and empty state when no sales exist", async () => {
        const menuData = {
            ...mockAnalyticsData,
            range: "today",
            charts: {
                ...mockAnalyticsData.charts,
                topItems: [
                    { menuItemId: 1, name: "Espresso", image: "https://example.com/espresso.jpg", qty: 40, revenue: 4800 },
                    { menuItemId: 2, name: "Butter Croissant", image: null, qty: 5, revenue: 750 },
                ],
                bottomItems: [
                    { menuItemId: 2, name: "Butter Croissant", qty: 5, revenue: 750 },
                    { menuItemId: 1, name: "Espresso", qty: 40, revenue: 4800 },
                ],
                categories: [
                    { name: "Beverages", qty: 40, revenue: 4800, contributionPct: 86.5 },
                    { name: "Bakery", qty: 5, revenue: 750, contributionPct: 13.5 },
                ],
            },
        };
        api.get.mockResolvedValueOnce({ data: menuData });

        render(
            <MemoryRouter initialEntries={["/owner/analytics?section=menu"]}>
                <OwnerAnalytics />
            </MemoryRouter>
        );

        expect(await screen.findByText("Top Selling Items")).toBeInTheDocument();
        expect(screen.getByText("Lowest Selling Items")).toBeInTheDocument();
        expect(screen.getByText("Category Performance")).toBeInTheDocument();
        expect(screen.getByText("Espresso")).toBeInTheDocument();
        expect(screen.getByAltText("Espresso")).toHaveAttribute("src", "https://example.com/espresso.jpg");
        expect(screen.getByText("1. Butter Croissant")).toBeInTheDocument();
        expect(screen.getAllByText("40 qty").length).toBeGreaterThan(0);
        expect(screen.getAllByText("₹4,800.00").length).toBeGreaterThan(0);
        expect(screen.getByText("86.5%")).toBeInTheDocument();
        expect(screen.getByText("40 sold")).toBeInTheDocument();

        // Switching to Yesterday with empty menu sales shows empty state message
        api.get.mockResolvedValueOnce({
            data: {
                ...mockAnalyticsData,
                range: "yesterday",
                charts: { ...mockAnalyticsData.charts, topItems: [], bottomItems: [] },
            },
        });
        fireEvent.click(screen.getByRole("button", { name: "Yesterday" }));

        expect(await screen.findByText("No menu sales recorded for this period.")).toBeInTheDocument();
    });
});
