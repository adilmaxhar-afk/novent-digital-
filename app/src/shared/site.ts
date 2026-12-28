import { z } from "zod";

// The website format shared by the API, preview and (later) editor, AI and publisher.

const text = (max: number) => z.string().max(max);
const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #7025e9");
// Only web, mail, phone and in-page links: blocks javascript: and data: URLs.
const link = z.string().max(500).regex(/^(https?:\/\/|mailto:|tel:|#|\/)/, "Unsupported link");
const id = z.string().min(1).max(64);

const base = { id };
export const sectionSchema = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("hero"), heading: text(160), body: text(600), buttonLabel: text(60), buttonLink: link }),
  z.object({ ...base, type: z.literal("features"), heading: text(160), items: z.array(z.object({ title: text(80), body: text(300) })).max(12) }),
  z.object({ ...base, type: z.literal("about"), heading: text(160), body: text(3000) }),
  z.object({ ...base, type: z.literal("contact"), heading: text(160), body: text(600), email: text(200) }),
  z.object({ ...base, type: z.literal("footer"), body: text(300) })
]);

export const pageSchema = z.object({
  id,
  title: text(60).min(1),
  slug: z.string().regex(/^[a-z0-9-]{0,60}$/),
  sections: z.array(sectionSchema).max(40)
});

export const siteSchema = z.object({
  businessName: text(100).min(1),
  design: z.object({
    primary: colour,
    background: colour,
    text: colour,
    font: z.enum(["sans", "serif", "mono"])
  }),
  pages: z.array(pageSchema).min(1).max(20)
});

export type Section = z.infer<typeof sectionSchema>;
export type Page = z.infer<typeof pageSchema>;
export type Site = z.infer<typeof siteSchema>;

export const categories = [
  "Restaurant", "Car dealership", "Automotive garage", "Clothing brand", "Agency",
  "Construction", "Real estate", "Portfolio", "Technology", "E-commerce", "Other"
] as const;

export const optionalPages = ["Services", "About", "Contact"] as const;

export const newProjectSchema = z.object({
  businessName: z.string().trim().min(1, "Enter your business name").max(100),
  category: z.enum(categories),
  description: z.string().trim().min(10, "Describe your business in at least 10 characters").max(600),
  primary: colour,
  pages: z.array(z.enum(optionalPages)).max(3)
});
export type NewProject = z.infer<typeof newProjectSchema>;

/** Builds an editable starter from the form. This is not AI generation. */
export function starterSite(input: NewProject, newId: () => string): Site {
  const footer = (): Section => ({ id: newId(), type: "footer", body: `© ${input.businessName}` });
  const about = (): Section => ({ id: newId(), type: "about", heading: `About ${input.businessName}`, body: input.description });
  const contact = (): Section => ({ id: newId(), type: "contact", heading: "Contact us", body: "Get in touch with our team.", email: "" });
  const services = (): Section => ({
    id: newId(), type: "features", heading: "What we offer",
    items: [1, 2, 3].map((n) => ({ title: `Service ${n}`, body: "Describe this service." }))
  });
  const builders = { Services: services, About: about, Contact: contact };
  const extra = [...new Set(input.pages)];

  return {
    businessName: input.businessName,
    design: { primary: input.primary, background: "#ffffff", text: "#141428", font: "sans" },
    pages: [
      {
        id: newId(), title: "Home", slug: "",
        sections: [
          { id: newId(), type: "hero", heading: input.businessName, body: input.description, buttonLabel: "Get in touch", buttonLink: "#contact" },
          services(), about(), contact(), footer()
        ]
      },
      ...extra.map((title) => ({
        id: newId(), title, slug: title.toLowerCase(),
        sections: [builders[title](), footer()]
      }))
    ]
  };
}
