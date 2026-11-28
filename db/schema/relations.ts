
import { relations } from "drizzle-orm";

import { users } from "./users";
import {
  shipperProfiles,
  brokerProfiles,
} from "./profiles";

import {
  driverProfiles,
  vehicles,
} from "./fleet";

import {
  quotes,
  bookings,
  shipments,
} from "./freight";

import {
  dispatchAssignments,
  trackingEvents,
  proofOfDeliveries,
} from "./dispatch";

import {
  invoices,
  payments,
  refunds,
  invoiceLineItems,
  creditNotes,
} from "./finance";

import {
  session as sessions,
  account as accounts,
} from "./auth";

// Users
export const usersRelations = relations(users, ({ many }) => ({
  shipperProfiles: many(shipperProfiles),
  brokerProfiles: many(brokerProfiles),
  driverProfiles: many(driverProfiles),

  sessions: many(sessions),
  accounts: many(accounts),

  createdQuotes: many(quotes),

  dispatchAssignments: many(dispatchAssignments),
  trackingEvents: many(trackingEvents),
  uploadedProofOfDeliveries: many(proofOfDeliveries),

  createdPayments: many(payments),
  createdRefunds: many(refunds),
  approvedRefunds: many(refunds),
  createdCreditNotes: many(creditNotes),

  approvedPaymentTermsBookings: many(bookings),
  cancelledBookings: many(bookings),
}));

// Shipper profiles
export const shipperProfilesRelations = relations(
  shipperProfiles,
  ({ one, many }) => ({
    user: one(users, {
      fields: [shipperProfiles.userId],
      references: [users.id],
    }),

    quotes: many(quotes),
  })
);

// Broker profiles
export const brokerProfilesRelations = relations(
  brokerProfiles,
  ({ one, many }) => ({
    user: one(users, {
      fields: [brokerProfiles.userId],
      references: [users.id],
    }),

    quotes: many(quotes),
  })
);

// Driver profiles
export const driverProfilesRelations = relations(
  driverProfiles,
  ({ one, many }) => ({
    user: one(users, {
      fields: [driverProfiles.userId],
      references: [users.id],
    }),

    dispatchAssignments: many(dispatchAssignments),
  })
);

// Vehicles
export const vehiclesRelations = relations(
  vehicles,
  ({ many }) => ({
    dispatchAssignments: many(dispatchAssignments),
  })
);

// Quotes
export const quotesRelations = relations(
  quotes,
  ({ one }) => ({
    shipper: one(shipperProfiles, {
      fields: [quotes.shipperProfileId],
      references: [shipperProfiles.id],
    }),

    broker: one(brokerProfiles, {
      fields: [quotes.brokerProfileId],
      references: [brokerProfiles.id],
    }),

    createdBy: one(users, {
      fields: [quotes.createdByUserId],
      references: [users.id],
    }),

    booking: one(bookings),
  })
);

// Bookings
export const bookingsRelations = relations(
  bookings,
  ({ one, many }) => ({
    quote: one(quotes, {
      fields: [bookings.quoteId],
      references: [quotes.id],
    }),

    shipment: one(shipments),

    payments: many(payments),

    paymentTermsApprover: one(users, {
      fields: [bookings.paymentTermsApprovedBy],
      references: [users.id],
    }),

    cancelledBy: one(users, {
      fields: [bookings.cancelledByUserId],
      references: [users.id],
    }),
  })
);

// Shipments
export const shipmentsRelations = relations(
  shipments,
  ({ one, many }) => ({
    booking: one(bookings, {
      fields: [shipments.bookingId],
      references: [bookings.id],
    }),

    dispatchAssignments: many(dispatchAssignments),
    trackingEvents: many(trackingEvents),

    proofOfDelivery: one(proofOfDeliveries),
    invoice: one(invoices),
  })
);

// Dispatch assignments
export const dispatchAssignmentsRelations = relations(
  dispatchAssignments,
  ({ one }) => ({
    shipment: one(shipments, {
      fields: [dispatchAssignments.shipmentId],
      references: [shipments.id],
    }),

    driver: one(driverProfiles, {
      fields: [dispatchAssignments.driverProfileId],
      references: [driverProfiles.id],
    }),

    vehicle: one(vehicles, {
      fields: [dispatchAssignments.vehicleId],
      references: [vehicles.id],
    }),

    dispatcher: one(users, {
      fields: [dispatchAssignments.dispatcherUserId],
      references: [users.id],
    }),
  })
);

// Tracking events
export const trackingEventsRelations = relations(
  trackingEvents,
  ({ one }) => ({
    shipment: one(shipments, {
      fields: [trackingEvents.shipmentId],
      references: [shipments.id],
    }),

    createdBy: one(users, {
      fields: [trackingEvents.createdByUserId],
      references: [users.id],
    }),
  })
);

// Proof of delivery
export const proofOfDeliveriesRelations = relations(
  proofOfDeliveries,
  ({ one }) => ({
    shipment: one(shipments, {
      fields: [proofOfDeliveries.shipmentId],
      references: [shipments.id],
    }),

    uploadedBy: one(users, {
      fields: [proofOfDeliveries.uploadedByUserId],
      references: [users.id],
    }),
  })
);

// Invoices
export const invoicesRelations = relations(
  invoices,
  ({ one, many }) => ({
    shipment: one(shipments, {
      fields: [invoices.shipmentId],
      references: [shipments.id],
    }),

    payments: many(payments),
    lineItems: many(invoiceLineItems),
    creditNotes: many(creditNotes),
  })
);

// Payments
export const paymentsRelations = relations(
  payments,
  ({ one, many }) => ({
    booking: one(bookings, {
      fields: [payments.bookingId],
      references: [bookings.id],
    }),

    invoice: one(invoices, {
      fields: [payments.invoiceId],
      references: [invoices.id],
    }),

    createdBy: one(users, {
      fields: [payments.createdByUserId],
      references: [users.id],
    }),

    refunds: many(refunds),
  })
);

// Refunds
export const refundsRelations = relations(
  refunds,
  ({ one, many }) => ({
    payment: one(payments, {
      fields: [refunds.paymentId],
      references: [payments.id],
    }),

    createdBy: one(users, {
      fields: [refunds.createdByUserId],
      references: [users.id],
    }),

    approvedBy: one(users, {
      fields: [refunds.approvedByUserId],
      references: [users.id],
    }),

    creditNotes: many(creditNotes),
  })
);

// Credit notes
export const creditNotesRelations = relations(
  creditNotes,
  ({ one }) => ({
    invoice: one(invoices, {
      fields: [creditNotes.invoiceId],
      references: [invoices.id],
    }),
    refund: one(refunds, {
      fields: [creditNotes.refundId],
      references: [refunds.id],
    }),
    createdBy: one(users, {
      fields: [creditNotes.createdByUserId],
      references: [users.id],
    }),
  })
);

// Invoice line items
export const invoiceLineItemsRelations = relations(
  invoiceLineItems,
  ({ one }) => ({
    invoice: one(invoices, {
      fields: [invoiceLineItems.invoiceId],
      references: [invoices.id],
    }),
  })
);

// Better Auth sessions
export const sessionsRelations = relations(
  sessions,
  ({ one }) => ({
    user: one(users, {
      fields: [sessions.userId],
      references: [users.id],
    }),
  })
);

// Better Auth accounts
export const accountsRelations = relations(
  accounts,
  ({ one }) => ({
    user: one(users, {
      fields: [accounts.userId],
      references: [users.id],
    }),
  })
);
