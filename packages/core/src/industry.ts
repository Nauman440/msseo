/**
 * MSScore targets one industry for now: HVAC companies (heating, ventilation, air
 * conditioning). Every place that describes the customer's business, suggests services
 * or tells the AI who it works for reads from here, so widening the product later is
 * a change in one file plus the copy that names it.
 */
export const INDUSTRY = {
  id: 'hvac',
  /** Short name for headings and chips. */
  name: 'HVAC',
  /** One business, in a sentence: "an HVAC company". */
  company: 'an HVAC company',
  /** Many businesses: "HVAC companies". */
  companies: 'HVAC companies',
  /** What they do, spelled out for owners and the AI. */
  trade: 'heating, ventilation and air conditioning (HVAC)',
} as const;

/** Services offered on the sign-up form and used as the default research inputs. */
export const HVAC_SERVICES = [
  'AC repair',
  'AC installation',
  'AC maintenance',
  'Furnace repair',
  'Furnace installation',
  'Heat pump repair',
  'Heat pump installation',
  'Ductless mini split installation',
  'Duct cleaning',
  'Boiler repair',
  'Water heater repair',
  'Indoor air quality',
  'Emergency HVAC repair',
  'HVAC maintenance plan',
] as const;

/** The services the keyword research starts from when a site gives us nothing else. */
export const DEFAULT_HVAC_SERVICES = ['AC repair', 'AC installation', 'Furnace repair', 'Heat pump installation', 'HVAC maintenance'];

/** One line telling a model who the customer is. Used in every OpenAI prompt that writes for the business. */
export const INDUSTRY_CONTEXT =
  'The business is a local HVAC company (heating, ventilation and air conditioning: AC, furnaces, heat pumps, ductwork, boilers, indoor air quality). Write for homeowners and property managers looking for HVAC service.';
