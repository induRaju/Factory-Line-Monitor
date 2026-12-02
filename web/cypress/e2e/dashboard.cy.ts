// Runs against the built app with the API mocked, so it needs no backend:
//   npm run build && npm run e2e

describe("factory dashboard", () => {
  beforeEach(() => {
    cy.intercept("GET", "/api/machines", { fixture: "machines.json" }).as("machines");
    cy.intercept("GET", "/api/alerts?status=open", { fixture: "alerts.json" }).as("alerts");
    cy.intercept("GET", "/api/machines/*/telemetry*", { fixture: "history.json" }).as("history");
    // An empty live stream: this test checks rendering and actions, not streaming.
    cy.intercept("GET", "/api/stream", {
      statusCode: 200,
      headers: { "content-type": "text/event-stream" },
      body: ": connected\n\n",
    });
    cy.visit("/");
    cy.wait(["@machines", "@alerts"]);
  });

  it("shows every machine with its health", () => {
    cy.get("[data-testid^=machine-]").should("have.length", 6);
    cy.get("[data-testid=machine-weld-01]").should("have.class", "health-critical").and("contain", "Fault");
    cy.get("[data-testid=machine-paint-01]").should("have.class", "health-warning");
    cy.get("[data-testid=machine-cnc-01]").should("have.class", "health-ok");
    cy.contains("1 critical");
    cy.contains("1 warning");
  });

  it("lists critical alerts first and acknowledges one", () => {
    cy.get("[data-testid^=alert-]").first().should("contain", "Robotic Welder reported a fault");

    cy.get("[data-testid=alert-11]").contains("button", "Acknowledge").should("be.disabled");
    cy.get("input[aria-label='Operator name']").type("Indu");

    cy.fixture("alerts.json").then((alerts) => {
      cy.intercept("POST", "/api/alerts/11/ack", {
        ...alerts[0],
        acknowledgedBy: "Indu",
        acknowledgedAt: new Date().toISOString(),
      }).as("ack");
    });
    cy.get("[data-testid=alert-11]").contains("button", "Acknowledge").click();
    cy.wait("@ack").its("request.body").should("deep.equal", { by: "Indu" });
    cy.get("[data-testid=alert-11]").should("contain", "Acknowledged by Indu");
  });

  it("opens a machine's history charts", () => {
    cy.get("[data-testid=machine-paint-01]").click();
    cy.wait("@history").its("request.url").should("include", "minutes=15");
    cy.get("[role=dialog]").should("contain", "Paint Booth").and("contain", "limit 45 °C");
    cy.contains("button", "1 h").click();
    cy.wait("@history").its("request.url").should("include", "minutes=60");
    cy.get("button[aria-label=Close]").click();
    cy.get("[role=dialog]").should("not.exist");
  });
});
