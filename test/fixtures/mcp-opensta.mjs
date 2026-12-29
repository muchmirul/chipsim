import assert from "node:assert/strict";

const mapped = `module mapped(input data_in, output data_out);
  BUF_X1 u_buffer (.A(data_in), .Y(data_out));
endmodule
`;
const constraints = `create_clock -name virtual -period 10
set_input_delay -clock virtual -max 1 [get_ports data_in]
set_input_delay -clock virtual -min 0.5 [get_ports data_in]
set_output_delay -clock virtual -max 1 [get_ports data_out]
set_output_delay -clock virtual -min 0 [get_ports data_out]
`;
// Original scalar timing fixture. Its delays make both checks observable
// without installing a PDK or relying on proprietary timing data.
const liberty = `library(chipsim_fixture) {
  delay_model : table_lookup;
  time_unit : "1ns";
  voltage_unit : "1V";
  current_unit : "1mA";
  capacitive_load_unit (1,pf);
  input_threshold_pct_rise : 50;
  input_threshold_pct_fall : 50;
  output_threshold_pct_rise : 50;
  output_threshold_pct_fall : 50;
  slew_lower_threshold_pct_rise : 20;
  slew_lower_threshold_pct_fall : 20;
  slew_upper_threshold_pct_rise : 80;
  slew_upper_threshold_pct_fall : 80;
  cell(BUF_X1) {
    area : 1.0;
    pin(A) { direction : input; capacitance : 0.01; }
    pin(Y) {
      direction : output;
      function : "A";
      timing() {
        related_pin : "A";
        timing_sense : positive_unate;
        cell_rise(scalar) { values("0.10"); }
        cell_fall(scalar) { values("0.10"); }
        rise_transition(scalar) { values("0.05"); }
        fall_transition(scalar) { values("0.05"); }
      }
    }
  }
}
`;
const tcl = `read_liberty cells.lib
read_verilog mapped.v
link_design mapped
read_sdc design.sdc
report_checks -path_delay min_max
set setup [sta::worst_slack -max]
set hold [sta::worst_slack -min]
if {$setup > 1e20 || $hold > 1e20} { error "No timed path" }
set result [open timing.json w]
puts $result [format {{"setup":%.9g,"hold":%.9g}} $setup $hold]
close $result
exit
`;

export const timingInputs = {
  "mapped.v": mapped,
  "design.sdc": constraints,
  "cells.lib": liberty,
  "timing.tcl": tcl,
};

export async function verifyInstalledOpenSta(call, finish, image) {
  const corner = "fixture-typical";
  const design = {
    format: "chipsim-design",
    version: 1,
    id: "netlist-opensta",
    tasks: {
      sta: {
        adapter: "command",
        inputs: ["mapped.v", "design.sdc", "cells.lib", "timing.tcl"],
        options: {
          command: "docker",
          args: [
            "run",
            "--rm",
            "--user",
            process.getuid() + ":" + process.getgid(),
            "--volume",
            "{workspace}:/work",
            "--workdir",
            "/work",
            "--entrypoint",
            "sta",
            image,
            "-exit",
            "timing.tcl",
          ],
          context: { stage: "mapped-netlist", corner, units: { time: "ns" } },
        },
        checks: [
          {
            name: "timing",
            path: "timing.json",
            field: "setup",
            operator: "gte",
            value: 0,
            scope: "Virtual-clock setup slack",
            unit: "ns",
          },
          {
            name: "hold",
            path: "timing.json",
            field: "hold",
            operator: "gte",
            value: 0,
            scope: "Virtual-clock hold slack",
            unit: "ns",
          },
        ],
        outputs: [{ path: "timing.json", kind: "report" }],
      },
    },
    targets: {
      sta: {
        tasks: ["sta"],
        requiredChecks: ["sta:timing", "sta:hold", "sta:outputs"],
      },
    },
  };
  const lock = { format: "chipsim-lock", version: 1, dependencies: [] };
  for (const [path, text] of Object.entries({
    "chipsim.design.json": JSON.stringify(design),
    "chipsim.lock.json": JSON.stringify(lock),
    ...timingInputs,
  }))
    await call("file_write", { path, text, expectedHash: null });

  const before = await call("workflow_plan", { goal: "timing" });
  assert.deepEqual(
    before.stages.map((s) => s.id),
    ["signoff"],
  );
  assert.equal(before.stages[0].target, "sta");
  const action = before.nextActions.find(
    (entry) => entry.tool === "chipsim_job_start",
  );
  assert.ok(action);
  const job = await call("job_start", {
    ...action.arguments,
    requestId: "native-opensta",
  });
  const done = await finish(call, job.id);
  assert.equal(
    done.ready,
    true,
    done.ready ? undefined : (await call("job_logs", { job: job.id })).text,
  );
  const planned = await call("workflow_plan", {
    goal: "timing",
    run: done.run,
  });
  assert.equal(planned.status, "complete");
  assert.equal(
    planned.stages[0].evidence.checks.find((check) => check.name === "timing")
      .context.corner,
    corner,
  );
  const checks = await call("checks", { target: "sta", run: done.run });
  const measured = Object.fromEntries(
    checks.checks
      .filter(({ name }) => ["timing", "hold"].includes(name))
      .map(({ name, verdict, metrics }) => {
        assert.equal(verdict, "pass");
        assert.equal(metrics[0].unit, "ns");
        assert.ok(metrics[0].observed > 0 && metrics[0].observed < 10);
        return [name, metrics[0].observed];
      }),
  );
  assert.deepEqual(Object.keys(measured).sort(), ["hold", "timing"]);
  console.log(
    "PASS installed MCP OpenSTA",
    JSON.stringify({ run: done.run, ...measured }),
  );
}
