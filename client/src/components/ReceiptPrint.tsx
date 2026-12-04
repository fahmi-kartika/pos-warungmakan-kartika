import { formatRupiah, formatTimeWIB } from "../lib/api";
import type { Transaction } from "../types";

interface ReceiptPrintProps {
  transaction: Transaction | null;
  cashierName: string;
}

export function ReceiptPrint({ transaction, cashierName }: ReceiptPrintProps) {
  if (!transaction) return null;

  return (
    <div className="print-only">
      <div style={{ textAlign: "center", marginBottom: "6px" }}>
        <div style={{ fontWeight: "bold", fontSize: "13px" }}>WARUNG MAKAN KARTIKA</div>
        <div>================================</div>
      </div>

      <div style={{ marginBottom: "6px" }}>
        <div>No   : {transaction.receiptNumber || "-"}</div>
        <div>Tgl  : {formatTimeWIB(transaction.transactionAt)}</div>
        <div>Kasir: {cashierName}</div>
        {transaction.customerLabel && <div>Meja : {transaction.customerLabel}</div>}
      </div>

      <div>--------------------------------</div>
      <div style={{ margin: "4px 0" }}>
        {transaction.items.map((item, idx) => (
          <div key={idx} style={{ marginBottom: "3px" }}>
            <div>{item.itemName}</div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span>
                {item.quantity} x {formatRupiah(item.unitPrice)}
              </span>
              <span>{formatRupiah(item.subtotal)}</span>
            </div>
          </div>
        ))}
      </div>
      <div>--------------------------------</div>

      <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold" }}>
        <span>TOTAL</span>
        <span>{formatRupiah(transaction.totalAmount)}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <span>Bayar ({transaction.paymentMethod || "-"})</span>
        <span>{formatRupiah(transaction.amountPaid ?? transaction.totalAmount)}</span>
      </div>
      {transaction.paymentMethod === "CASH" && (
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span>Kembali</span>
          <span>{formatRupiah(transaction.changeAmount ?? 0)}</span>
        </div>
      )}

      {transaction.notes && (
        <div style={{ marginTop: "4px" }}>Ket: {transaction.notes}</div>
      )}

      <div style={{ textAlign: "center", marginTop: "8px" }}>
        <div>================================</div>
        <div>Terima Kasih</div>
        <div>Selamat Menikmati!</div>
      </div>
    </div>
  );
}
