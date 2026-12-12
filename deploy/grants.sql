-- Grant only business data access. Prisma migration history stays private.
GRANT SELECT ON lab_info TO autospace_app;
GRANT SELECT, INSERT, UPDATE ON users, companies, company_memberships,
  garages, garage_addresses, slots, bookings, valet_tasks, payment_checkouts
  TO autospace_app;
GRANT SELECT, INSERT ON garage_reviews, booking_timeline_events, stripe_webhook_events
  TO autospace_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO autospace_app;
