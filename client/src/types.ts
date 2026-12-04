export interface User {
  id: string;
  name: string;
  username?: string | null;
  role: "OWNER" | "CASHIER";
}

export interface Shift {
  id: number;
  cashierId: string;
  cashierName: string;
  openedAt: string;
  closedAt?: string | null;
  openingCash: number;
  closingCashActual?: number | null;
  closingCashExpected?: number | null;
  difference?: number | null;
  status: "OPEN" | "CLOSED";
}

export interface MenuItem {
  id: number;
  name: string;
  category: string;
  price: number;
  isActive: boolean;
  needsReview: boolean;
}

export interface CartItem {
  menu_id: number | null;
  item_name: string;
  unit_price: number;
  quantity: number;
}

export interface TransactionItem {
  id: number;
  transactionId: string;
  menuId: number | null;
  itemName: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
}

export interface Transaction {
  id: string;
  receiptNumber: string | null;
  customerLabel: string | null;
  notes: string | null;
  isBackdated: boolean;
  status: "OPEN" | "PAID" | "VOID";
  paymentMethod: "CASH" | "QRIS" | null;
  totalAmount: number;
  amountPaid: number | null;
  changeAmount: number | null;
  voidReason: string | null;
  transactionAt: string;
  paidAt: string | null;
  items: TransactionItem[];
}

export interface DashboardSummary {
  date: string;
  totalOmzet: number;
  cashOmzet: number;
  qrisOmzet: number;
  paidCount: number;
  openBillsCount: number;
  openBillsTotal: number;
  voidCount: number;
  voidTotal: number;
  needsReviewMenusCount: number;
  shift: Shift | null;
}
