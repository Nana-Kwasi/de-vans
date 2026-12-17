import { CustomerApi } from "@/api/endpoints";
import { QueryClient } from "@tanstack/react-query";
import { useAuth } from "@/store/auth";

/**
 * Makes `address` the profile's default delivery address on the server, so Edit profile,
 * checkout and the Home header all show the same place. Fire-and-forget: a failure only
 * means the profile catches up on the next save. Skipped when signed out, or when the
 * profile has no email (the backend requires one on this endpoint).
 */
export function syncDefaultAddress(address: string, qc?: QueryClient) {
  const { customer, setCustomer } = useAuth.getState();
  const value = address.trim();
  if (!customer?.email || !value || customer.defaultAddress === value) return;
  CustomerApi.createProfile({
    fullName: customer.fullName,
    email: customer.email,
    phoneNumber: customer.phoneNumber ?? undefined,
    defaultAddress: value,
  })
    .then((saved) => {
      setCustomer(saved);
      qc?.setQueryData(["me"], saved);
    })
    .catch(() => {});
}
