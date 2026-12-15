import { allSchemas } from "#core/schema-fields";
import { typesOf } from "#core/product-schema";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext, PageContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { flattenJsonLd } from "#core/parser";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

// LocalBusiness and its transitive subtypes in the Schema.org vocabulary
// (https://schema.org/version/latest/schemaorg-current-https.jsonld, 2026-12-15).
const LOCAL_BUSINESS_TYPES = new Set([
  "AccountingService",
  "AdultEntertainment",
  "AmusementPark",
  "AnimalShelter",
  "ArchiveOrganization",
  "ArtGallery",
  "Attorney",
  "Audiology",
  "AutoBodyShop",
  "AutoDealer",
  "AutoPartsStore",
  "AutoRental",
  "AutoRepair",
  "AutoWash",
  "AutomatedTeller",
  "AutomotiveBusiness",
  "Bakery",
  "BankOrCreditUnion",
  "BarOrPub",
  "BeautySalon",
  "BedAndBreakfast",
  "BikeStore",
  "BookStore",
  "BowlingAlley",
  "Brewery",
  "CafeOrCoffeeShop",
  "Campground",
  "Casino",
  "ChildCare",
  "ClothingStore",
  "ComedyClub",
  "CommunityHealth",
  "ComputerStore",
  "ConvenienceStore",
  "CovidTestingFacility",
  "DaySpa",
  "Dentist",
  "DepartmentStore",
  "Dermatology",
  "DietNutrition",
  "Distillery",
  "DryCleaningOrLaundry",
  "Electrician",
  "ElectronicsStore",
  "Emergency",
  "EmergencyService",
  "EmploymentAgency",
  "EntertainmentBusiness",
  "ExerciseGym",
  "FastFoodRestaurant",
  "FinancialService",
  "FireStation",
  "Florist",
  "FoodEstablishment",
  "FurnitureStore",
  "GardenStore",
  "GasStation",
  "GeneralContractor",
  "Geriatric",
  "GolfCourse",
  "GovernmentOffice",
  "GroceryStore",
  "Gynecologic",
  "HVACBusiness",
  "HairSalon",
  "HardwareStore",
  "HealthAndBeautyBusiness",
  "HealthClub",
  "HobbyShop",
  "HomeAndConstructionBusiness",
  "HomeGoodsStore",
  "Hospital",
  "Hostel",
  "Hotel",
  "HousePainter",
  "IceCreamShop",
  "IndividualPhysician",
  "InsuranceAgency",
  "InternetCafe",
  "JewelryStore",
  "LegalService",
  "Library",
  "LiquorStore",
  "LocalBusiness",
  "Locksmith",
  "LodgingBusiness",
  "MedicalBusiness",
  "MedicalClinic",
  "MensClothingStore",
  "Midwifery",
  "MobilePhoneStore",
  "Motel",
  "MotorcycleDealer",
  "MotorcycleRepair",
  "MovieRentalStore",
  "MovieTheater",
  "MovingCompany",
  "MusicStore",
  "NailSalon",
  "NightClub",
  "Notary",
  "Nursing",
  "Obstetric",
  "OfficeEquipmentStore",
  "Oncologic",
  "Ophthalmology",
  "Optician",
  "Optometric",
  "Otolaryngologic",
  "OutletStore",
  "PawnShop",
  "Pediatric",
  "PetStore",
  "Pharmacy",
  "Physician",
  "PhysiciansOffice",
  "Physiotherapy",
  "PlasticSurgery",
  "Plumber",
  "Podiatric",
  "PoliceStation",
  "PostOffice",
  "PrimaryCare",
  "ProfessionalService",
  "Psychiatric",
  "PublicHealth",
  "PublicSwimmingPool",
  "RadioStation",
  "RealEstateAgent",
  "RecyclingCenter",
  "Resort",
  "Restaurant",
  "RoofingContractor",
  "SelfStorage",
  "ShoeStore",
  "ShoppingCenter",
  "SkiResort",
  "SportingGoodsStore",
  "SportsActivityLocation",
  "SportsClub",
  "StadiumOrArena",
  "Store",
  "TattooParlor",
  "TelevisionStation",
  "TennisComplex",
  "TireShop",
  "TouristInformationCenter",
  "ToyStore",
  "TravelAgency",
  "VacationRental",
  "WholesaleStore",
  "Winery",
]);

/** A structured PostalAddress block (JSON-LD, microdata, or RDFa). */
function hasPostalAddressBlock(page: PageContext): boolean {
  const schemas = flattenJsonLd(page.structuredData ?? page.jsonLd);
  if (
    schemas.some((s) =>
      typesOf(s as Record<string, unknown>).includes("PostalAddress"),
    )
  ) {
    return true;
  }
  return (
    page.$(
      '[itemtype~="https://schema.org/PostalAddress"], [itemtype~="http://schema.org/PostalAddress"]',
    ).length > 0
  );
}

/** A link/CTA that points to a store locator or physical store locations. */
function hasStoreLocatorLink(page: PageContext): boolean {
  let found = false;
  page.$("a[href]").each((_, el) => {
    if (found) return;
    /* v8 ignore next */
    const href = (page.$(el).attr("href") ?? "").toLowerCase();
    const text = page.$(el).text().toLowerCase();
    if (
      /store-?locator|store-?finder|find-a-?store|find-a-?location|where-to-buy|\/stores?(\/|$|\?)|\/locations?(\/|$|\?)/i.test(
        href,
      ) ||
      /\bstore locator\b|\bfind a store\b|\bstore finder\b|\bour locations\b|\bfind a location\b|\bwhere to buy\b/i.test(
        text,
      )
    ) {
      found = true;
    }
  });
  return found;
}

/**
 * Real physical-location signal: a structured PostalAddress AND a
 * store-locator/locations link co-occurring on the same page. The previous
 * heuristic flagged any page containing a 5-digit number (e.g. an order total
 * or a zip in a footer newsletter form), over-triggering this audit on
 * online-only DTC stores that have no storefront.
 */
function hasPhysicalLocationSignals(page: PageContext): boolean {
  return hasPostalAddressBlock(page) && hasStoreLocatorLink(page);
}

export class LocalBusinessSchemaAudit extends Audit {
  static override meta: AuditMeta = {
    id: "structured-data/local-business-schema",
    category: "structured-data",
    title: "LocalBusiness/ProfessionalService schema",
    failureTitle: "LocalBusiness/ProfessionalService schema",
    description:
      "Checks for LocalBusiness or a recognized Schema.org subtype when a structured address and store-locator link indicate a physical business location.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/structured-data/local-business-schema.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    applicablePageTypes: [PageType.Homepage],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "Google Search and Maps can use LocalBusiness markup to display business details in search features such as knowledge panels.",
      fix: "Use the most specific LocalBusiness subtype for the location, with a name and a PostalAddress. Telephone and opening hours are recommended.",
      code: `{
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "name": "Your Business",
  "address": {
    "@type": "PostalAddress",
    "streetAddress": "123 Main St",
    "addressLocality": "City",
    "addressRegion": "ST",
    "postalCode": "12345"
  },
  "telephone": "+1-555-555-5555",
  "openingHours": "Mo-Fr 09:00-17:00"
}`,
      effort: FixEffort.Easy,
      docsUrl:
        "https://developers.google.com/search/docs/appearance/structured-data/local-business",
      tags: ["json-ld", "schema", "local-business", "location"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const pagesWithLocation = ctx.pages.filter((p) =>
      hasPhysicalLocationSignals(p),
    );

    if (pagesWithLocation.length === 0) {
      return this.notApplicable(
        "No physical store signals detected (no PostalAddress block paired with a store-locator link).",
        "LocalBusiness or a subtype when a site shows physical location indicators.",
        "No physical location indicators found.",
      );
    }

    const schemas = allSchemas(ctx.pages);
    const localSchemas = schemas.filter((schema) =>
      typesOf(schema as Record<string, unknown>).some((type) =>
        LOCAL_BUSINESS_TYPES.has(type),
      ),
    );

    const found = localSchemas.length > 0;

    if (found) {
      return this.pass(
        `LocalBusiness or subtype schema found (${localSchemas.length} instance(s)).`,
        "LocalBusiness or a subtype when a site shows physical location indicators.",
        `${localSchemas.length} LocalBusiness or subtype schema(s)`,
      );
    }

    return this.fail(
      "Physical location indicators detected but no LocalBusiness or subtype schema found.",
      "LocalBusiness or a subtype when a site shows physical location indicators.",
      "None",
      {
        priority: CheckPriority.Medium,
        description: LocalBusinessSchemaAudit.meta.guidance!.fix,
        code: `{
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "name": "Business Name",
  "address": { "@type": "PostalAddress", "streetAddress": "123 Main St", "addressLocality": "City", "addressRegion": "ST", "postalCode": "12345" },
  "telephone": "+1-555-555-5555"
}`,
      },
    );
  }
}
