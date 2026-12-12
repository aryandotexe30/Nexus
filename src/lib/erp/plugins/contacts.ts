import { definePlugin, F } from "../types";

const p = definePlugin({ name: "contacts", label: "Contacts", icon: "👥", depends: ["base"], category: "Sales", description: "Customers and suppliers with credit limits and payment terms." });

p.model({
  name: "contacts.partner", label: "Partner", plural: "Partners", icon: "🏢",
  fields: [
    F.char("name", "Name", { required: true, track: true }),
    F.bool("is_customer", "Customer", { default: 1 }), F.bool("is_supplier", "Supplier", { default: 0 }),
    F.char("email", "Email"), F.char("phone", "Phone"), F.char("website", "Website"),
    F.char("tax_id", "GST / Tax ID"), F.char("city", "City"), F.char("country", "Country", { default: "India" }),
    F.char("industry", "Industry"),
    F.money("credit_limit", "Credit limit", { default: 0, track: true }),
    F.int("payment_terms_days", "Payment terms (days)", { default: 30 }),
    F.bool("active", "Active", { default: 1 }),
    F.text("notes", "Notes"),
  ],
  listFields: ["name", "is_customer", "is_supplier", "city", "industry", "credit_limit"],
  searchFields: ["name", "email", "city", "tax_id"], order: "name asc",
  filters: [{ label: "Customers", domain: [["is_customer", "=", 1]] }, { label: "Suppliers", domain: [["is_supplier", "=", 1]] }],
  form: [
    { title: "Company", fields: ["name", "is_customer", "is_supplier", "industry", "active"] },
    { title: "Contact", fields: ["email", "phone", "website", "city", "country", "tax_id"] },
    { title: "Commercial terms", fields: ["credit_limit", "payment_terms_days"] },
    { title: "Notes", fields: ["notes"] },
  ],
});

p.menu("Contacts", [{ label: "Partners", model: "contacts.partner" }], "👥");
export default p;
