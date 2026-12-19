import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import React from "react";
import OwnerLayout from "../layouts/OwnerLayout";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";

const mockUser = {
  id: 1,
  name: "Restaurant Owner",
  email: "owner@tiffzy.com",
  role: "OWNER",
  restaurantId: 1,
  restaurant: { id: 1, name: "Tiffzy Bistro", slug: "tiffzy-bistro" },
};

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: mockUser,
    token: "fake-owner-jwt",
    logout: vi.fn(),
  }),
}));

const { mockAxiosInstance, socketHandlers } = vi.hoisted(() => {
  const instance = {
    get: vi.fn().mockResolvedValue({ data: {} }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
    interceptors: {
      request: { use: vi.fn(), eject: vi.fn() },
      response: { use: vi.fn(), eject: vi.fn() },
    },
  };
  return { mockAxiosInstance: instance, socketHandlers: {} };
});

vi.mock("axios", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    create: () => mockAxiosInstance,
  },
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: {
      on: vi.fn((ev, cb) => {
        socketHandlers[ev] = cb;
      }),
      off: vi.fn((ev) => {
        delete socketHandlers[ev];
      }),
      emit: vi.fn(),
    },
  }),
}));

describe("OwnerLayout (/owner) — Long Occupancy Alert Indicator & Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(socketHandlers).forEach((k) => delete socketHandlers[k]);
    localStorage.clear();
  });

  it("displays LONG OCCUPANCY red warning only on >90m table, and Continue Table clears warning while keeping table occupied", async () => {
    const now = Date.now();
    const tablesPayload = [
      {
        id: 12,
        tableNo: "A1",
        seats: 4,
        isOccupied: true,
        status: "OCCUPIED",
        occupancyAlertActive: true,
        occupancyAlertTriggeredAt: new Date(now - 5 * 60 * 1000).toISOString(),
        occupancyAlertAcknowledgedAt: null,
        activeSession: {
          id: 501,
          status: "OPEN",
          openedAt: new Date(now - 105 * 60 * 1000).toISOString(),
          occupancyAlertActive: true,
        },
        activeOrders: [{ id: 9587, orderNo: "ORD-9587", total: 600, status: "PLACED", paymentStatus: "PENDING" }],
      },
      {
        id: 13,
        tableNo: "A2",
        seats: 4,
        isOccupied: true,
        status: "OCCUPIED",
        occupancyAlertActive: false,
        activeSession: {
          id: 502,
          status: "OPEN",
          openedAt: new Date(now - 25 * 60 * 1000).toISOString(),
          occupancyAlertActive: false,
        },
        activeOrders: [],
      },
    ];

    axios.get.mockImplementation((url) => {
      if (url.includes("/tables")) return Promise.resolve({ data: tablesPayload });
      if (url.includes("/staff")) return Promise.resolve({ data: { staff: [] } });
      if (url.includes("/notifications")) return Promise.resolve({ data: { notifications: [], unreadCount: 0 } });
      return Promise.resolve({ data: {} });
    });

    axios.post.mockImplementationOnce(() => {
      tablesPayload[0].occupancyAlertActive = false;
      tablesPayload[0].occupancyAlertAcknowledgedAt = new Date().toISOString();
      tablesPayload[0].occupancyAlertStatus = "ACKNOWLEDGED";
      tablesPayload[0].activeSession.occupancyAlertActive = false;
      tablesPayload[0].activeSession.occupancyAlertAcknowledgedAt = tablesPayload[0].occupancyAlertAcknowledgedAt;
      return Promise.resolve({
        data: {
          success: true,
          occupancyAlertAcknowledgedAt: tablesPayload[0].occupancyAlertAcknowledgedAt,
          occupancyAlertStatus: "ACKNOWLEDGED",
          occupancyAlertAction: "CONTINUE_TABLE",
        },
      });
    });

    render(
      <MemoryRouter initialEntries={["/owner"]}>
        <OwnerLayout />
      </MemoryRouter>
    );

    const alertBtn = await screen.findByRole("button", { name: /Long Occupancy Alert for Table A1/i });
    expect(alertBtn).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Long Occupancy Alert for Table A2/i })).not.toBeInTheDocument();

    // Open compact action dialog
    fireEvent.click(alertBtn);
    expect(screen.getByText("Continue Table")).toBeInTheDocument();
    expect(screen.getByText("Free Table")).toBeInTheDocument();

    // Click Continue Table
    fireEvent.click(screen.getByText("Continue Table"));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining("/owner/1/tables/12/occupancy-alert/acknowledge"),
        expect.objectContaining({
          sessionId: 501,
          action: "CONTINUE_TABLE",
        })
      );
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Long Occupancy Alert for Table A1/i })).not.toBeInTheDocument();
    });
  });

  it("updates LONG OCCUPANCY indicator in real time via table:session_updated without refresh", async () => {
    const now = Date.now();
    const tablesPayload = [
      {
        id: 14,
        tableNo: "B1",
        seats: 4,
        isOccupied: true,
        status: "OCCUPIED",
        occupancyAlertActive: true,
        occupancyAlertTriggeredAt: new Date(now - 2 * 60 * 1000).toISOString(),
        activeSession: {
          id: 601,
          status: "OPEN",
          openedAt: new Date(now - 95 * 60 * 1000).toISOString(),
          occupancyAlertActive: true,
        },
        activeOrders: [],
      },
    ];

    axios.get.mockImplementation((url) => {
      if (url.includes("/tables")) return Promise.resolve({ data: tablesPayload });
      if (url.includes("/staff")) return Promise.resolve({ data: { staff: [] } });
      if (url.includes("/notifications")) return Promise.resolve({ data: { notifications: [], unreadCount: 0 } });
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/owner"]}>
        <OwnerLayout />
      </MemoryRouter>
    );

    await screen.findByRole("button", { name: /Long Occupancy Alert for Table B1/i });

    act(() => {
      socketHandlers["table:session_updated"]?.({
        restaurantId: 1,
        tableId: 14,
        sessionId: 601,
        status: "OPEN",
        occupancyAlertActive: false,
        occupancyAlertAcknowledgedAt: new Date().toISOString(),
        occupancyAlertStatus: "ACKNOWLEDGED",
        occupancyAlertAction: "CONTINUE_TABLE",
      });
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Long Occupancy Alert for Table B1/i })).not.toBeInTheDocument();
    });
  });

  it("hides seat count on table cards and displays table name + seat capacity in the three-dot menu header", async () => {
    const tables = [
      {
        id: 21,
        key: "21",
        assignmentKey: "table-id-21",
        tableNo: "T1",
        seats: 4,
        groupName: "Main Hall",
        isActive: true,
        isOccupied: false,
        activeOrders: [],
      },
      {
        id: 22,
        key: "22",
        assignmentKey: "table-id-22",
        tableNo: "T2",
        seats: 6,
        groupName: "Main Hall",
        isActive: true,
        isOccupied: false,
        activeOrders: [],
      },
    ];

    axios.get.mockImplementation((url) => {
      if (url.includes("/tables")) return Promise.resolve({ data: tables });
      if (url.includes("/staff")) return Promise.resolve({ data: { staff: [] } });
      if (url.includes("/notifications")) return Promise.resolve({ data: { notifications: [], unreadCount: 0 } });
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/owner"]}>
        <OwnerLayout />
      </MemoryRouter>
    );

    const t1MenuBtn = await screen.findByRole("button", { name: /Table T1 actions/i });
    const t2MenuBtn = await screen.findByRole("button", { name: /Table T2 actions/i });

    // Seat count is NOT rendered on the table cards
    expect(screen.queryByText("4 Seats")).not.toBeInTheDocument();
    expect(screen.queryByText("6 Seats")).not.toBeInTheDocument();

    // Open T1 three-dot menu -> shows Table T1 and 4 Seats
    fireEvent.click(t1MenuBtn);
    expect(await screen.findByText("4 Seats")).toBeInTheDocument();

    // Open T2 three-dot menu -> shows Table T2 and 6 Seats
    fireEvent.click(t2MenuBtn);
    expect(await screen.findByText("6 Seats")).toBeInTheDocument();
  });

  it("defaults to 70% zoom and proportionally scales table card dimensions, typography, and grid spacing on Zoom In, Zoom Out, and Reset", async () => {
    localStorage.removeItem("owner_table_zoom_level_v2");
    const tables = [
      {
        id: 31,
        key: "31",
        assignmentKey: "table-id-31",
        tableNo: "T1",
        seats: 4,
        groupName: "Main Hall",
        isActive: true,
        isOccupied: true,
        activeOrders: [{ id: 1, orderNo: "ORD-1", status: "PLACED", total: 100 }],
      },
    ];

    axios.get.mockImplementation((url) => {
      if (url.includes("/tables")) return Promise.resolve({ data: tables });
      if (url.includes("/staff")) return Promise.resolve({ data: { staff: [] } });
      if (url.includes("/notifications")) return Promise.resolve({ data: { notifications: [], unreadCount: 0 } });
      return Promise.resolve({ data: {} });
    });

    const { container } = render(
      <MemoryRouter initialEntries={["/owner"]}>
        <OwnerLayout />
      </MemoryRouter>
    );

    const zoomOutBtn = await screen.findByRole("button", { name: "Zoom Out" });
    const zoomInBtn = screen.getByRole("button", { name: "Zoom In" });
    const zoomValue = screen.getByTestId("table-zoom-value");
    const grid = screen.getByTestId("table-grid-Main Hall");
    const card = container.querySelector('[data-table-card="true"]');

    // 70% default on initial load (Reset hidden at default)
    expect(zoomValue).toHaveTextContent("70%");
    expect(screen.queryByRole("button", { name: "Reset" })).not.toBeInTheDocument();
    expect(card.style.minHeight).toBe("95px");
    expect(card.style.padding).toBe("8px");
    expect(grid.style.gridTemplateColumns).toContain("95px");

    // Zoom In to 80%, 90%, 100%
    fireEvent.click(zoomInBtn);
    expect(zoomValue).toHaveTextContent("80%");
    expect(card.style.minHeight).toBe("109px");
    expect(card.style.padding).toBe("10px");
    expect(grid.style.gridTemplateColumns).toContain("109px");

    fireEvent.click(zoomInBtn);
    expect(zoomValue).toHaveTextContent("90%");
    expect(card.style.minHeight).toBe("122px");

    fireEvent.click(zoomInBtn);
    expect(zoomValue).toHaveTextContent("100%");
    expect(card.style.minHeight).toBe("136px");
    expect(card.style.padding).toBe("12px");
    expect(grid.style.gridTemplateColumns).toContain("136px");

    // Zoom Out to 60% and clamp at 50%
    fireEvent.click(zoomOutBtn);
    fireEvent.click(zoomOutBtn);
    fireEvent.click(zoomOutBtn);
    fireEvent.click(zoomOutBtn);
    expect(zoomValue).toHaveTextContent("60%");
    expect(card.style.minHeight).toBe("82px");

    fireEvent.click(zoomOutBtn);
    expect(zoomValue).toHaveTextContent("50%");
    expect(zoomOutBtn).toBeDisabled();

    // Reset restores default 70%
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(zoomValue).toHaveTextContent("70%");
    expect(card.style.minHeight).toBe("95px");
    expect(card.style.padding).toBe("8px");
    expect(grid.style.gridTemplateColumns).toContain("95px");
  });
});
